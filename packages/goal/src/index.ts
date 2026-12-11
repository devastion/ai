import { randomUUID } from 'node:crypto';
import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import { statusText as themedStatus } from '@devastion/ui/display';
import type {
  AgentBeforeSettleEvent,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  SessionBoundaryDraft,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { name, schema } from './config.ts';
import {
  addTokens,
  atBoundary,
  continuationPrompt,
  finish,
  onUserMessage,
  parseStart,
  startGoal,
  statusText,
} from './state.ts';
import type { Boundary, Goal, GoalStatus, Limits } from './state.ts';

const ENTRY = 'goal';
const CONTINUE_MESSAGE = 'goal-continue';
const STATUS = 'goal';
const COMPLETE_TOOL = 'goal_complete';
const BLOCKED_TOOL = 'goal_blocked';
const COMMANDS = ['pause', 'resume', 'clear'];
const GOAL_STATUSES: ReadonlyArray<GoalStatus> = [
  'active',
  'paused',
  'complete',
  'blocked',
  'limited',
];

type Level = 'info' | 'warning' | 'error';

interface RunReply {
  text: string;
  usedTools: boolean;
  error?: string;
}

function isGoal(value: unknown): value is Goal {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'objective' in value &&
    typeof value.objective === 'string' &&
    'status' in value &&
    typeof value.status === 'string' &&
    GOAL_STATUSES.some((status) => status === value.status) &&
    'tokensUsed' in value &&
    typeof value.tokensUsed === 'number' &&
    'autoTurns' in value &&
    typeof value.autoTurns === 'number' &&
    'noProgress' in value &&
    typeof value.noProgress === 'number'
  );
}

function isContinuation(
  message: AgentBeforeSettleEvent['context']['contextMessages'][number],
): boolean {
  return 'customType' in message && message.customType === CONTINUE_MESSAGE;
}

function textOf(message: { content: ReadonlyArray<{ type: string }> }): string {
  return message.content
    .flatMap((part) =>
      part.type === 'text' && 'text' in part && typeof part.text === 'string'
        ? [part.text]
        : [],
    )
    .join('')
    .trim();
}

function runOf(
  messages: AgentBeforeSettleEvent['context']['contextMessages'],
): RunReply {
  const replies = [];
  for (const message of [...messages].reverse()) {
    if (message.role === 'toolResult') {
      continue;
    }
    if (message.role !== 'assistant') {
      break;
    }
    replies.push(message);
  }
  const [last] = replies;
  return {
    text: last === undefined ? '' : textOf(last),
    usedTools: replies.some((message) =>
      message.content.some((part) => part.type === 'toolCall'),
    ),
    ...(last?.errorMessage !== undefined && { error: last.errorMessage }),
  };
}

function boundaryOf(
  event: AgentBeforeSettleEvent,
  toolsActive: boolean,
): Boundary {
  const run = runOf(event.context.contextMessages);
  return {
    outcome: event.outcome,
    pending: event.context.pendingMessages.length > 0,
    toolsActive,
    reply: { text: run.text, usedTools: run.usedTools },
    ...(run.error !== undefined && { error: run.error }),
  };
}

function tokensOf(usage: { input: number; output: number }): number {
  return usage.input + usage.output;
}

function say(ctx: ExtensionContext, message: string, level?: Level): void {
  if (ctx.hasUI) {
    ctx.ui.notify(message, level);
  } else {
    process.stdout.write(`${message}\n`);
  }
}

export default function goal(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const dialogs = createDialogs(pi, name);
  let current: Goal | undefined;

  function limits(): Limits {
    const { maxAutoTurns, noProgressTurns } = config.get();
    return { maxAutoTurns, noProgressTurns };
  }

  function showStatus(ctx: ExtensionContext): void {
    if (!ctx.hasUI) {
      return;
    }
    const text = statusText(current, limits());
    ctx.ui.setStatus(
      STATUS,
      text === undefined ? undefined : themedStatus(ctx.ui.theme, text),
    );
  }

  function update(ctx: ExtensionContext, next: Goal | undefined): void {
    current = next;
    pi.appendEntry(ENTRY, next ?? null);
    showStatus(ctx);
  }

  function restore(ctx: ExtensionContext): void {
    current = undefined;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === 'custom' && entry.customType === ENTRY) {
        current = isGoal(entry.data) ? entry.data : undefined;
      }
    }
    showStatus(ctx);
  }

  function send(ctx: ExtensionContext, text: string): void {
    if (ctx.isIdle()) {
      pi.sendUserMessage(text);
    } else {
      pi.sendUserMessage(text, { deliverAs: 'followUp' });
    }
  }

  async function start(
    args: string,
    ctx: ExtensionCommandContext,
  ): Promise<void> {
    const parsed = parseStart(args);
    if ('error' in parsed) {
      say(ctx, parsed.error, 'error');
      return;
    }
    if (
      current !== undefined &&
      (current.status === 'active' || current.status === 'paused')
    ) {
      const replace = await dialogs.confirm(ctx, {
        title: 'Replace the current goal?',
        summary: current.objective,
        body: 'The current goal stops and the new one starts.',
      });
      if (!replace) {
        return;
      }
    }
    update(ctx, startGoal(parsed.objective, randomUUID(), parsed.tokenBudget));
    say(
      ctx,
      pi.getActiveTools().includes(COMPLETE_TOOL)
        ? `Goal set: ${parsed.objective}`
        : 'Goal set. It waits until plan mode ends.',
    );
    send(ctx, parsed.objective);
  }

  function show(ctx: ExtensionCommandContext): void {
    if (current === undefined) {
      say(ctx, 'No goal is set. Start one with /goal <objective>.');
      return;
    }
    const budget =
      current.tokenBudget === undefined ? '' : ` of ${current.tokenBudget}`;
    say(
      ctx,
      [
        `Goal: ${current.objective}`,
        `Status: ${current.status}`,
        `Automatic turns: ${current.autoTurns} of ${limits().maxAutoTurns}`,
        `Tokens: ${current.tokensUsed}${budget}`,
        ...(current.note === undefined ? [] : [`Note: ${current.note}`]),
      ].join('\n'),
    );
  }

  function pause(ctx: ExtensionCommandContext): void {
    if (current?.status !== 'active') {
      say(ctx, 'No active goal to pause.', 'warning');
      return;
    }
    update(ctx, { ...current, status: 'paused' });
    say(ctx, 'Goal paused (/goal resume)');
  }

  function resume(ctx: ExtensionCommandContext): void {
    if (current?.status !== 'paused') {
      say(ctx, 'No paused goal to resume.', 'warning');
      return;
    }
    const next: Goal = {
      ...current,
      status: 'active',
      autoTurns: 0,
      noProgress: 0,
      lastFingerprint: undefined,
    };
    update(ctx, next);
    say(ctx, 'Goal resumed.');
    send(ctx, continuationPrompt(next, limits()));
  }

  function clear(ctx: ExtensionCommandContext): void {
    if (current === undefined) {
      say(ctx, 'No goal to clear.', 'warning');
      return;
    }
    update(ctx, undefined);
    say(ctx, 'Goal cleared.');
  }

  function finishFromTool(
    ctx: ExtensionContext,
    status: 'complete' | 'blocked',
    note: string,
  ): Promise<{
    content: Array<{ type: 'text'; text: string }>;
    details: { status: string };
  }> {
    if (current?.status !== 'active') {
      return Promise.reject(new Error('There is no active goal to finish.'));
    }
    update(ctx, finish(current, status, note));
    say(
      ctx,
      status === 'complete'
        ? `Goal complete: ${note}`
        : `Goal blocked: ${note}`,
      status === 'complete' ? 'info' : 'warning',
    );
    return Promise.resolve({
      content: [{ type: 'text', text: `Goal ${status}.` }],
      details: { status },
    });
  }

  pi.on('session_start', (_event, ctx) => {
    restore(ctx);
  });

  pi.on('session_tree', (_event, ctx) => {
    restore(ctx);
  });

  pi.on('input', (event) => {
    if (event.source !== 'interactive' || current === undefined) {
      return;
    }
    const next = onUserMessage(current);
    if (next !== current) {
      current = next;
      pi.appendEntry(ENTRY, next);
    }
  });

  pi.on('message_end', (event) => {
    if (current?.status !== 'active' || event.message.role !== 'assistant') {
      return;
    }
    current = addTokens(current, tokensOf(event.message.usage));
  });

  pi.on('agent_before_settle', (event, ctx) => {
    if (current?.status !== 'active') {
      return undefined;
    }
    const decision = atBoundary(
      current,
      boundaryOf(event, pi.getActiveTools().includes(COMPLETE_TOOL)),
      limits(),
    );
    current = decision.goal;
    showStatus(ctx);
    if (decision.notice !== undefined) {
      say(ctx, decision.notice, 'warning');
    }
    const stateEntry: SessionBoundaryDraft = {
      type: 'custom',
      customType: ENTRY,
      data: decision.goal,
    };
    if (!decision.continue) {
      return { entries: [...event.entries, stateEntry] };
    }
    const continuation: SessionBoundaryDraft = {
      type: 'custom_message',
      customType: CONTINUE_MESSAGE,
      content: continuationPrompt(decision.goal, limits()),
      display: false,
      details: { goalId: decision.goal.id },
    };
    return {
      entries: [...event.entries, stateEntry, continuation],
      continue: true,
    };
  });

  pi.on('agent_settled', (event, ctx) => {
    if (!event.aborted || current?.status !== 'active') {
      return;
    }
    update(ctx, { ...current, status: 'paused' });
    say(ctx, 'Goal paused (/goal resume)', 'warning');
  });

  pi.on('context', (event) => {
    const continuations = event.messages.flatMap((message, index) =>
      isContinuation(message) ? [index] : [],
    );
    const newest = continuations.at(-1);
    if (continuations.length <= 1) {
      return undefined;
    }
    return {
      messages: event.messages.filter(
        (message, index) => !isContinuation(message) || index === newest,
      ),
    };
  });

  pi.registerCommand(name, {
    description:
      'Keep the agent working toward an objective across turns: /goal <objective>, /goal pause, /goal resume, /goal clear',
    getArgumentCompletions: (prefix) => {
      const items = COMMANDS.flatMap((command) =>
        command.startsWith(prefix) ? [{ value: command, label: command }] : [],
      );
      return items.length > 0 ? items : null;
    },
    handler: async (args, ctx) => {
      const text = args.trim();
      if (text === '') {
        show(ctx);
      } else if (text === 'pause') {
        pause(ctx);
      } else if (text === 'resume') {
        resume(ctx);
      } else if (text === 'clear') {
        clear(ctx);
      } else {
        await start(text, ctx);
      }
    },
  });

  pi.registerTool({
    name: COMPLETE_TOOL,
    label: 'Goal complete',
    description:
      'Mark the goal met. The summary is the evidence that every part of the objective is done.',
    promptSnippet: 'Mark the active goal as complete, with evidence',
    promptGuidelines: [
      'Call goal_complete only with evidence that every part of the goal objective is met.',
    ],
    parameters: Type.Object({
      summary: Type.String({
        description: 'Evidence that every part of the objective is met.',
      }),
    }),
    execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return finishFromTool(ctx, 'complete', params.summary);
    },
  });

  pi.registerTool({
    name: BLOCKED_TOOL,
    label: 'Goal blocked',
    description:
      'Stop the goal because progress needs the user. The reason says what blocks progress and what the user must do.',
    promptSnippet: 'Stop the active goal when progress needs the user',
    promptGuidelines: [
      'Call goal_blocked only when progress needs the user; keep working otherwise.',
    ],
    parameters: Type.Object({
      reason: Type.String({
        description: 'What blocks progress and what the user must do.',
      }),
    }),
    execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return finishFromTool(ctx, 'blocked', params.reason);
    },
  });
}
