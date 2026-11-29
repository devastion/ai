import { describeError, truncate } from '@devastion/pi-lib';

import type { GuardContext } from './context.ts';
import { NO_UI_SUFFIX, blockReason, redact } from './format.ts';
import { decide, settle } from './policy.ts';
import type { Verdict } from './policy.ts';
import { createPrompter } from './prompt.ts';
import type { PromptRequest } from './prompt.ts';
import { sessionKey } from './state.ts';
import type { DecisionLabel, GuardState, LogEntry } from './state.ts';
import { classifyTool, targetOf } from './tools.ts';

export const STATUS_KEY = 'guard';
const AUDIT_TYPE = 'guard:decision';
const MISMATCH_TYPE = 'guard:input-changed';
const AUDIT_TARGET_LIMIT = 200;
const DENIED_SUFFIX = '(denied or no answer)';

/** Returned for a call that may run: pi treats `undefined` as "no objection". */
const PROCEED = undefined;

export type AuditSink = (type: string, data: unknown) => void;
/** Receives the rule id and decision label of every recorded decision (no target, no content). */
export type DecisionSink = (ruleId: string, decision: DecisionLabel) => void;

export type CallInfo = {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: Readonly<Record<string, unknown>>;
};

export type BlockResult = { readonly block: true; readonly reason: string };

/** One call being decided: what ran, what it targets, and why guard cares. */
type Subject = { readonly tool: string; readonly target: string; readonly verdict: Verdict };

type Refusal = { readonly label: DecisionLabel; readonly suffix: string };

/** What happens to an `ask` before any dialog: run, refuse, or show the dialog. */
type Gate =
  | { readonly kind: 'allow'; readonly label: DecisionLabel }
  | { readonly kind: 'refuse'; readonly refusal: Refusal }
  | { readonly kind: 'prompt' };

function internalError(error: unknown): Verdict {
  const message = describeError(error);
  return {
    decision: 'deny',
    rule: {
      id: 'guard.internal-error',
      reason: `Guard could not inspect this call (${message})`,
      source: 'default',
    },
  };
}

export class Interceptor {
  private readonly state: GuardState;
  private readonly audit: AuditSink;
  private readonly onDecision: DecisionSink;
  private readonly prompter = createPrompter();

  public constructor(state: GuardState, audit: AuditSink, onDecision: DecisionSink) {
    this.state = state;
    this.audit = audit;
    this.onDecision = onDecision;
  }

  public async onToolCall(call: CallInfo, ctx: GuardContext): Promise<BlockResult | undefined> {
    const target = this.targetOf(call);
    this.state.inspected.set(call.toolCallId, target);
    const subject: Subject = { tool: call.toolName, target, verdict: this.inspect(call, ctx) };
    if (subject.verdict.decision === 'ask') {
      const outcome = await this.ask(ctx, subject);
      return outcome;
    }
    if (subject.verdict.decision === 'deny') {
      this.record(subject, 'deny');
      return this.block(ctx, subject);
    }
    return PROCEED;
  }

  /**
   * Handlers run in extension load order, so a later extension can rewrite input guard already
   * inspected. This looks again and records a mismatch; it cannot block.
   */
  public onExecutionStart(call: CallInfo, ctx: GuardContext): void {
    const before = this.state.inspected.get(call.toolCallId);
    this.state.inspected.delete(call.toolCallId);
    const after = this.targetOf(call);
    if (before !== undefined && before !== after) {
      this.audit(MISMATCH_TYPE, {
        tool: call.toolName,
        timestamp: Date.now(),
        before: truncate(redact(before), AUDIT_TARGET_LIMIT),
        after: truncate(redact(after), AUDIT_TARGET_LIMIT),
      });
      ctx.ui.notify(
        `guard: ${call.toolName} input changed after guard inspected it (another extension rewrote it)`,
        'warning',
      );
    }
  }

  private targetOf(call: CallInfo): string {
    const kind = classifyTool(call.toolName, this.state.config.toolKinds, call.input);
    return targetOf(kind, call.toolName, call.input) ?? '';
  }

  private inspect(call: CallInfo, ctx: GuardContext): Verdict {
    try {
      return decide({ toolName: call.toolName, input: call.input }, this.state.config, ctx.cwd);
    } catch (error: unknown) {
      // Fail closed: a call that cannot be inspected is not run.
      return internalError(error);
    }
  }

  private gate(ctx: GuardContext, subject: Subject, key: string): Gate {
    if (this.state.isPaused()) {
      return { kind: 'allow', label: 'ask-paused' };
    }
    if (this.state.approvals.has(key)) {
      return { kind: 'allow', label: 'ask-approved-session' };
    }
    if (settle(subject.verdict, ctx.hasUI) === 'deny') {
      return { kind: 'refuse', refusal: { label: 'ask-denied-no-ui', suffix: NO_UI_SUFFIX } };
    }
    return { kind: 'prompt' };
  }

  private async ask(ctx: GuardContext, subject: Subject): Promise<BlockResult | undefined> {
    const key = sessionKey(subject.tool, subject.target);
    const gate = this.gate(ctx, subject, key);
    if (gate.kind === 'prompt') {
      const outcome = await this.prompt(ctx, subject, key);
      return outcome;
    }
    if (gate.kind === 'refuse') {
      return this.refuse(ctx, subject, gate.refusal);
    }
    this.record(subject, gate.label);
    return PROCEED;
  }

  private async prompt(
    ctx: GuardContext,
    subject: Subject,
    key: string,
  ): Promise<BlockResult | undefined> {
    const choice = await this.prompter.confirm(ctx.ui, this.requestFor(ctx, subject, key));
    if (choice === 'deny') {
      return this.refuse(ctx, subject, { label: 'ask-denied', suffix: DENIED_SUFFIX });
    }
    this.record(subject, choice === 'session' ? 'ask-approved-session' : 'ask-approved');
    return PROCEED;
  }

  private requestFor(ctx: GuardContext, subject: Subject, key: string): PromptRequest {
    return {
      reason: subject.verdict.rule?.reason ?? 'Confirmation required',
      target: subject.target,
      timeoutMs: this.state.config.confirmTimeoutMs,
      signal: ctx.signal,
      precheck: () => (this.state.approvals.has(key) ? 'session' : undefined),
      onChoice: (choice) => {
        if (choice === 'session') {
          this.state.approvals.add(key);
        }
      },
    };
  }

  private refuse(ctx: GuardContext, subject: Subject, refusal: Refusal): BlockResult {
    this.record(subject, refusal.label);
    return this.block(ctx, subject, refusal.suffix);
  }

  private block(ctx: GuardContext, subject: Subject, suffix?: string): BlockResult {
    this.state.blocks += 1;
    ctx.ui.setStatus(STATUS_KEY, this.state.statusText());
    const { rule } = subject.verdict;
    const info = {
      ruleId: rule?.id ?? 'unknown',
      reason: rule?.reason ?? 'Blocked',
      target: subject.target,
    };
    return { block: true, reason: blockReason(suffix === undefined ? info : { ...info, suffix }) };
  }

  private record(subject: Subject, decision: DecisionLabel): void {
    const entry: LogEntry = {
      timestamp: Date.now(),
      tool: subject.tool,
      target: truncate(redact(subject.target), AUDIT_TARGET_LIMIT),
      ruleId: subject.verdict.rule?.id ?? 'unknown',
      decision,
      source: subject.verdict.rule?.source ?? 'default',
    };
    this.state.log.push(entry);
    this.audit(AUDIT_TYPE, entry);
    this.onDecision(entry.ruleId, entry.decision);
  }
}
