import { asRecord } from '@devastion/shared/json';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import {
  isSshRouted,
  playbookReview,
  routerReviewPhase,
} from '../lib/events.ts';
import type {
  PlaybookReviewRequest,
  RouterReviewPhaseRequest,
} from '../lib/events.ts';
import { exportMarkdown } from '../lib/markdown-export.ts';
import {
  applyMarkers,
  executionInstructions,
  extractSteps,
  extractSuggestions,
  isFinished,
  parseSnapshot,
  planInstructions,
  planMarkdown,
  progressLines,
  slug,
  snapshotType,
  summary,
} from '../lib/plan.ts';
import type { PlanSnapshot, StepStatus } from '../lib/plan.ts';
import { readOnlyTools } from '../lib/router-logic.ts';
import { sessionMask } from '../lib/secrets.ts';
import { choose } from '../lib/ui/choose.ts';
import { inputDialog } from '../lib/ui/input-dialog.ts';
import { toast } from '../lib/ui/toast.ts';

const PLAN_CONTEXT = 'plan-mode-context';
const EXEC_CONTEXT = 'plan-exec-context';
const STATUS = 'plan';
const WIDGET = 'plan-progress';
const architectTimeoutMs = 3 * 60 * 1000;
const maxBrief = 8000;

type Mode = 'off' | 'planning' | 'executing';
type Action =
  | { kind: 'refine' | 'implement' | 'save' | 'export' | 'open' | 'exit' }
  | { kind: 'suggestion'; text: string };

function textOf(message: { content?: unknown }): string {
  const { content } = message;
  if (typeof content === 'string') {
    return content;
  }
  return Array.isArray(content)
    ? content
        .flatMap((part: { type?: string; text?: string }) =>
          part.type === 'text' && typeof part.text === 'string'
            ? [part.text]
            : [],
        )
        .join('\n')
    : '';
}

function isReview(ctx: ExtensionContext): boolean {
  return ctx.model?.provider === 'router' && ctx.model.id === 'review';
}

async function pick(
  ctx: ExtensionContext,
  title: string,
  labels: Array<string>,
  signal: AbortSignal,
): Promise<number | undefined> {
  if (ctx.mode === 'tui') {
    const result = await choose(ctx, title, labels, { signal });
    return !signal.aborted && result.kind === 'choice'
      ? result.values[0]
      : undefined;
  }
  const value = await ctx.ui.select(title, labels, { signal });
  const index = value === undefined ? -1 : labels.indexOf(value);
  return signal.aborted || index === -1 ? undefined : index;
}

async function ask(
  ctx: ExtensionContext,
  title: string,
  signal?: AbortSignal,
  initial = '',
): Promise<string | undefined> {
  const value =
    ctx.mode === 'tui'
      ? await inputDialog(ctx, title, initial, signal, {
          multiline: title !== 'Markdown filename',
        })
      : await ctx.ui.input(title, initial, { signal });
  return signal?.aborted ? undefined : value?.trim() || undefined;
}

export default function plan(pi: ExtensionAPI): void {
  let mode: Mode = 'off';
  let busy = false;
  let generation = 0;
  let goal = '';
  let planText = '';
  let steps: Array<string> = [];
  let statuses: Array<StepStatus> = [];
  let completed = false;
  let dialog: AbortController | undefined;

  function render(ctx: ExtensionContext) {
    ctx.ui.setStatus(
      STATUS,
      mode === 'planning' ? 'Planning · read-only' : undefined,
    );
    ctx.ui.setWidget(
      WIDGET,
      mode === 'executing' ? progressLines(steps, statuses) : undefined,
    );
  }

  function reset(ctx?: ExtensionContext) {
    generation++;
    dialog?.abort();
    dialog = undefined;
    mode = 'off';
    busy = false;
    goal = '';
    planText = '';
    steps = [];
    statuses = [];
    completed = false;
    if (ctx) {
      try {
        render(ctx);
      } catch {
        // The UI of a replaced session may already be gone.
      }
    }
  }

  function setRouterPhase(phase: 'plan' | 'implement'): boolean {
    const request: RouterReviewPhaseRequest = { phase };
    pi.events.emit(routerReviewPhase, request);
    return request.applied === true;
  }

  function snapshots(ctx: ExtensionContext): Array<PlanSnapshot> {
    return ctx.sessionManager
      .getBranch()
      .flatMap((entry) =>
        entry.type === 'custom' && entry.customType === snapshotType
          ? (parseSnapshot(entry.data) ?? [])
          : [],
      )
      .toReversed();
  }

  async function architectBrief(ctx: ExtensionContext): Promise<string> {
    const request: PlaybookReviewRequest = {
      agents: ['architect'],
      readOnly: true,
      task: [
        `Read-only planning assessment in ${ctx.cwd}. Do not edit files or run checks.`,
        `Goal: ${goal}`,
        'Inspect entry points, callers, existing facilities and project instructions. Report who owns state and policy, the smallest viable design, files affected, rollout order, rollback boundaries and any ambiguity that would change the design. Cite path:line evidence.',
      ].join('\n\n'),
      signal: AbortSignal.timeout(architectTimeoutMs),
    };
    pi.events.emit(playbookReview, request);
    if (!request.result) {
      return '';
    }
    ctx.ui.setStatus(STATUS, 'Planning · consulting architect…');
    try {
      const [result] = await request.result;
      return result?.status === 'ok'
        ? `\n\nArchitect assessment (background from a read-only child; verify before relying on it):\n${result.text.slice(0, maxBrief)}`
        : '';
    } catch {
      return '';
    }
  }

  async function begin(ctx: ExtensionContext, text: string) {
    reset();
    mode = 'planning';
    goal = text;
    busy = true;
    const run = generation;
    setRouterPhase('plan');
    render(ctx);
    const brief = isReview(ctx) ? '' : await architectBrief(ctx);
    if (run !== generation) {
      return;
    }
    busy = false;
    render(ctx);
    pi.sendUserMessage(`${goal}${brief}`);
  }

  function implement(ctx: ExtensionContext): boolean {
    if (isReview(ctx) && !setRouterPhase('implement')) {
      toast(ctx, 'Could not leave Reviewed Handoff planning.', 'error');
      return false;
    }
    mode = 'executing';
    statuses = steps.map(() => 'pending');
    render(ctx);
    pi.sendUserMessage(
      'Implement the approved plan now, following the progress markers described in the plan execution notes.',
    );
    return true;
  }

  function menu(ctx: ExtensionContext) {
    const items: Array<{ label: string; action: Action }> = [
      { label: 'Refine plan', action: { kind: 'refine' } },
    ];
    if (steps.length) {
      items.push({ label: 'Implement plan', action: { kind: 'implement' } });
    }
    const fixed = [
      'Refine plan',
      'Implement plan',
      'Save plan',
      'Export as Markdown',
      'Open saved plan',
      'Exit planning',
    ];
    for (const text of extractSuggestions(planText, fixed)) {
      items.push({ label: text, action: { kind: 'suggestion', text } });
    }
    items.push(
      { label: 'Save plan', action: { kind: 'save' } },
      { label: 'Export as Markdown', action: { kind: 'export' } },
    );
    if (snapshots(ctx).length) {
      items.push({ label: 'Open saved plan', action: { kind: 'open' } });
    }
    items.push({ label: 'Exit planning', action: { kind: 'exit' } });
    return items;
  }

  async function decide(ctx: ExtensionContext) {
    dialog?.abort();
    const run = ++generation;
    const controller = new AbortController();
    dialog = controller;
    const { signal } = controller;
    const stale = () =>
      signal.aborted || run !== generation || mode !== 'planning';
    const send = (text: string) => {
      if (stale()) {
        return;
      }
      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        toast(ctx, 'Wait for the agent to settle first.', 'warning');
        return;
      }
      pi.sendUserMessage(text);
    };
    try {
      while (!stale()) {
        const items = menu(ctx);
        const index = await pick(
          ctx,
          'Plan ready. What next?',
          items.map((item) => item.label),
          signal,
        );
        const action = index === undefined ? undefined : items[index]?.action;
        if (stale() || !action) {
          return;
        }
        if (action.kind === 'exit') {
          mode = 'off';
          render(ctx);
          return;
        }
        if (action.kind === 'implement') {
          implement(ctx);
          return;
        }
        if (action.kind === 'suggestion') {
          send(
            `Explore this next, staying read-only, then revise the plan: ${action.text}`,
          );
          return;
        }
        if (action.kind === 'refine') {
          const change = await ask(ctx, 'What should change?', signal);
          if (change) {
            send(`Refine the plan: ${change}`);
            return;
          }
        } else if (action.kind === 'save') {
          pi.appendEntry(snapshotType, {
            goal,
            text: planText,
            savedAt: new Date().toISOString(),
          } satisfies PlanSnapshot);
          toast(ctx, 'Plan saved to this session branch.', 'info');
        } else if (action.kind === 'export') {
          if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
            toast(ctx, 'Export requires a trusted local project.', 'warning');
            continue;
          }
          const name = await ask(ctx, 'Markdown filename', signal, slug(goal));
          if (name && !stale()) {
            exportMarkdown(
              ctx,
              name,
              sessionMask(pi.events).mask(planMarkdown(goal, planText)),
            );
          }
        } else {
          const saved = snapshots(ctx);
          const chosen = await pick(
            ctx,
            'Open which saved plan?',
            saved.map(
              ({ goal: title, savedAt }) =>
                `${title} · ${savedAt.slice(0, 16)}`,
            ),
            signal,
          );
          const snapshot = chosen === undefined ? undefined : saved[chosen];
          if (snapshot && !stale()) {
            goal = snapshot.goal;
            planText = snapshot.text;
            steps = extractSteps(planText);
          }
        }
      }
    } finally {
      if (dialog === controller) {
        dialog = undefined;
      }
    }
  }

  async function enter(ctx: ExtensionContext, args: string) {
    if (ctx.mode !== 'tui' && ctx.mode !== 'rpc') {
      throw new Error('/plan requires interactive TUI or RPC mode.');
    }
    if (busy || !ctx.isIdle() || ctx.hasPendingMessages()) {
      toast(ctx, 'Wait for the agent to settle first.', 'warning');
      return;
    }
    let text = args.trim();
    if (!text) {
      if (mode === 'executing') {
        toast(ctx, summary(statuses), 'info');
        return;
      }
      if (mode === 'planning') {
        if (planText) {
          void decide(ctx);
        } else {
          toast(ctx, 'Planning is active. Describe what to plan.', 'info');
        }
        return;
      }
      const saved = snapshots(ctx);
      if (saved.length) {
        const signal = new AbortController().signal;
        const index = await pick(
          ctx,
          'Plan',
          ['New plan', 'Open saved plan'],
          signal,
        );
        if (index === undefined) {
          return;
        }
        if (index === 1) {
          const chosen = await pick(
            ctx,
            'Open which saved plan?',
            saved.map(
              ({ goal: title, savedAt }) =>
                `${title} · ${savedAt.slice(0, 16)}`,
            ),
            signal,
          );
          const snapshot = chosen === undefined ? undefined : saved[chosen];
          if (snapshot) {
            reset();
            mode = 'planning';
            goal = snapshot.goal;
            planText = snapshot.text;
            steps = extractSteps(planText);
            setRouterPhase('plan');
            render(ctx);
            void decide(ctx);
          }
          return;
        }
      }
      text = (await ask(ctx, 'What would you like to plan?')) ?? '';
      if (!text) {
        return;
      }
    }
    await begin(ctx, text);
  }

  pi.registerCommand('plan', {
    description: 'Plan read-only, then refine, save or implement: /plan [goal]',
    handler: (args, ctx) => enter(ctx, args),
  });
  pi.registerShortcut('ctrl+alt+p', {
    description: 'Enter plan mode',
    handler: (ctx) => enter(ctx, ''),
  });

  pi.on('session_start', (_event, ctx) => reset(ctx));
  pi.on('session_tree', (_event, ctx) => reset(ctx));
  pi.on('session_shutdown', (_event, ctx) => reset(ctx));

  pi.on('tool_call', ({ toolName }) => {
    if (mode !== 'planning') {
      return;
    }
    const definition = pi.getAllTools().find((tool) => tool.name === toolName);
    if (
      !readOnlyTools.has(toolName) ||
      definition?.sourceInfo.source !== 'builtin'
    ) {
      return {
        block: true,
        reason:
          'Plan mode is read-only. Choose Implement plan to enable other tools.',
      };
    }
  });

  pi.on('before_agent_start', () => {
    if (mode === 'planning') {
      return {
        message: {
          customType: PLAN_CONTEXT,
          content: planInstructions,
          display: false,
        },
      };
    }
    if (mode === 'executing') {
      return {
        message: {
          customType: EXEC_CONTEXT,
          content: executionInstructions(steps, statuses),
          display: false,
        },
      };
    }
  });

  pi.on('context', ({ messages }) => {
    const typeOf = (m: object): unknown => asRecord(m)?.customType;
    const keep = (type: string, active: boolean) => {
      const last = messages.findLastIndex((m) => typeOf(m) === type);
      return (m: object, index: number) =>
        typeOf(m) !== type || (active && index === last);
    };
    const planning = keep(PLAN_CONTEXT, mode === 'planning');
    const executing = keep(EXEC_CONTEXT, mode === 'executing');
    return {
      messages: messages.filter(
        (m, index) => planning(m, index) && executing(m, index),
      ),
    };
  });

  pi.on('agent_start', () => {
    completed = false;
  });

  pi.on('agent_end', ({ messages }, ctx) => {
    if (mode === 'planning') {
      const last = messages.at(-1);
      const text =
        last?.role === 'assistant' && last.stopReason === 'stop'
          ? textOf(last)
          : '';
      completed = Boolean(text.trim());
      if (completed) {
        planText = text;
        steps = extractSteps(text);
      }
    } else if (mode === 'executing') {
      for (const message of messages) {
        if (message.role === 'assistant') {
          statuses = applyMarkers(statuses, textOf(message));
        }
      }
      render(ctx);
    }
  });

  pi.on('agent_settled', ({ aborted }, ctx) => {
    if (mode === 'executing' && !aborted && isFinished(statuses)) {
      toast(ctx, `Plan finished: ${summary(statuses)}.`, 'info');
      reset(ctx);
      return;
    }
    if (
      mode === 'planning' &&
      completed &&
      !aborted &&
      !ctx.hasPendingMessages()
    ) {
      completed = false;
      void decide(ctx);
    }
  });
}
