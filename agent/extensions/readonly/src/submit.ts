import { PLAN_MODE_APPROVED_EVENT, emitMetric, isRecord } from '@devastion/pi-lib';
import type { PlanModeApprovedV1 } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';

import { PlanSchema, renderPlanMarkdown, writePlanFile } from './plan.ts';
import type { Plan } from './plan.ts';
import { leave, PLAN_ENTRY } from './state.ts';
import type { Env } from './state.ts';
import { SUBMIT_TOOL } from './tools.ts';

export type Decision = 'execute' | 'refine' | 'cancel' | 'none' | 'pending' | 'off';

type Details = { readonly decision: Decision; readonly plan?: Plan; readonly saved?: string };

type Outcome = {
  content: Array<{ type: 'text'; text: string }>;
  details: Details;
  isError?: boolean;
  terminate?: boolean;
};

function withSignal(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal === undefined ? {} : { signal };
}

const EXECUTE = 'Execute';
const REFINE = 'Refine';
const CANCEL = 'Cancel';

const OFF_TEXT = 'Plan mode is off; just do the work.';
const NO_UI_TEXT = 'Plan recorded. Approval needs the interactive UI; stop and wait.';
const CANCEL_TEXT = "The user didn't approve the plan. Stop and wait for the user.";
const APPROVED_TEXT =
  'Approved. Plan mode is off and all tools are back. Execute the plan step by step and verify each step as planned.';

function textOf(text: string): Outcome['content'] {
  return [{ type: 'text', text }];
}

function record(env: Env, plan: Plan, decision: Decision, feedback?: string): void {
  const { goal, steps } = plan;
  env.pi.appendEntry(PLAN_ENTRY, {
    goal,
    steps,
    decision,
    ...(feedback === undefined ? {} : { feedback }),
  });
  emitMetric(env.pi.events, 'readonly', 'decision', { decision, steps: steps.length });
}

async function approve(
  env: Env,
  ctx: ExtensionContext,
  plan: Plan,
  signal: AbortSignal | undefined,
): Promise<Outcome> {
  leave(env, ctx);
  const pending: Array<Promise<boolean>> = [];
  const payload: PlanModeApprovedV1 = {
    goal: plan.goal,
    steps: plan.steps,
    pending,
    ...withSignal(signal),
  };
  env.pi.events.emit(PLAN_MODE_APPROVED_EVENT, payload);
  const results = await Promise.all(pending);
  const seeded = results.includes(true);
  const todoNote = seeded ? '\n\nThe plan steps are in the todo list.' : '';
  const markdown = renderPlanMarkdown(plan);
  let saved: string | undefined;
  let note = '';
  if (env.config.savePlans) {
    try {
      saved = await writePlanFile(ctx.cwd, env.config.plansDir, plan, new Date());
      note = `\n\nSaved the plan to ${saved}.`;
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      note = `\n\nThe plan could not be saved: ${reason}`;
      ctx.ui.notify(`readonly: the plan could not be saved: ${reason}`, 'warning');
    }
  }
  return {
    content: textOf(`${APPROVED_TEXT}${todoNote}\n\n${markdown}${note}`),
    details:
      saved === undefined ? { decision: 'execute', plan } : { decision: 'execute', plan, saved },
  };
}

async function refine(
  ctx: ExtensionContext,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const feedback = await ctx.ui.input('What should change?', undefined, withSignal(signal));
  return feedback === undefined || feedback.trim() === '' ? undefined : feedback.trim();
}

async function decide(
  env: Env,
  ctx: ExtensionContext,
  plan: Plan,
  signal: AbortSignal | undefined,
): Promise<Outcome> {
  const open = (plan.questions ?? []).length > 0;
  // `select` has no default, so the first option is the one the cursor starts on.
  const options = open ? [REFINE, EXECUTE, CANCEL] : [EXECUTE, REFINE, CANCEL];
  const choice = await ctx.ui.select(`Plan: ${plan.goal}`, options, {
    ...withSignal(signal),
    blockedKind: 'permission',
  });
  if (choice === EXECUTE) {
    record(env, plan, 'execute');
    return approve(env, ctx, plan, signal);
  }
  if (choice === REFINE) {
    const feedback = await refine(ctx, signal);
    if (feedback !== undefined) {
      record(env, plan, 'refine', feedback);
      return {
        content: textOf(
          `Not approved yet. Change the plan: ${feedback}. Then call submit_plan again.`,
        ),
        details: { decision: 'refine', plan },
      };
    }
  }
  record(env, plan, 'cancel');
  return { content: textOf(CANCEL_TEXT), details: { decision: 'cancel', plan }, terminate: true };
}

type Call = {
  readonly env: Env;
  readonly ctx: ExtensionContext;
  readonly signal: AbortSignal | undefined;
  readonly show: (outcome: Outcome) => void;
};

async function execute(call: Call, plan: Plan): Promise<Outcome> {
  const { env, ctx, signal, show } = call;
  if (!env.mode.active) {
    return { content: textOf(OFF_TEXT), details: { decision: 'off' }, isError: true };
  }
  if (!ctx.hasUI) {
    record(env, plan, 'none');
    return {
      content: textOf(NO_UI_TEXT),
      details: { decision: 'none', plan },
      terminate: true,
    };
  }
  // The plan shows while the dialog is open: a partial result renders the Markdown.
  show({ content: textOf(renderPlanMarkdown(plan)), details: { decision: 'pending', plan } });
  const outcome = await decide(env, ctx, plan, signal);
  return outcome;
}

function isDetails(value: unknown): value is Details {
  return isRecord(value) && typeof value['decision'] === 'string';
}

const DECISION_LINE: Record<Decision, string> = {
  execute: 'Approved',
  refine: 'Changes requested',
  cancel: 'Not approved',
  none: 'Waiting for approval',
  pending: '',
  off: '',
};

/** Registers `submit_plan`. It is inactive until plan mode turns it on. */
export function registerSubmitPlan(env: Env): void {
  const pi: ExtensionAPI = env.pi;
  pi.registerTool({
    name: SUBMIT_TOOL,
    label: 'Submit Plan',
    description:
      'Submit the finished plan for the user to approve. Call it once the plan is ready, instead of describing it in prose. The user can approve, ask for changes or cancel.',
    promptSnippet: 'submit_plan: hand the finished plan to the user for approval (plan mode)',
    promptGuidelines: [
      'Call submit_plan when the plan is ready in plan mode; do not ask for approval in prose.',
      'Make each submit_plan step one change, with its files and the check that proves it.',
    ],
    parameters: PlanSchema,
    defaultActive: false,
    // oxlint-disable-next-line eslint/max-params -- pi's `execute` signature has five parameters
    execute: async (_id, params, signal, onUpdate, ctx) => {
      const outcome = await execute(
        { env, ctx, signal, show: (partial) => onUpdate?.(partial) },
        params,
      );
      return outcome;
    },
    renderCall: (args, theme) =>
      new Text(
        theme.fg('toolTitle', theme.bold('submit_plan')) +
          (typeof args.goal === 'string' ? ` ${args.goal}` : ''),
        0,
        0,
      ),
    renderResult: (result, _options, theme) => {
      const { details } = result;
      if (!isDetails(details) || details.plan === undefined) {
        const [first] = result.content;
        return new Text(first?.type === 'text' ? first.text : '', 0, 0);
      }
      const line = DECISION_LINE[details.decision];
      const head = line === '' ? '' : `${theme.fg('toolTitle', theme.bold(line))}\n\n`;
      return new Text(`${head}${renderPlanMarkdown(details.plan)}`, 0, 0);
    },
  });
}
