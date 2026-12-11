// Plan mode: /plan (or --plan) limits the agent to read/search tools and an allowlist of read-only shell commands while
// it writes a numbered plan. The user approves it in one action: normal tools return, `plan:approved` is emitted on
// `pi.events` with `{ steps: string[] }` (@devastion/todo listens), and the agent starts. This is independent of the
// safety gate, which still checks every call. State (on/off, the last steps) is kept in `plan-mode` session entries.
// Options: src/config.ts.
import { defineExtensionConfig } from '@devastion/config/extension';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { isReadOnlyCommand } from './commands.ts';
import { extractSteps } from './steps.ts';

const STATE_ENTRY = 'plan-mode';
const CONTEXT_TYPE = 'plan-mode-context';
const STATUS = 'plan-mode';
export const PLAN_APPROVED = 'plan:approved';

/** The tools active in plan mode: read and search, shell for the allowlist, and asking the user. */
const PLAN_TOOLS = ['read', 'bash', 'grep', 'find', 'ls', 'question'];
/** The tools restored when the state does not say which were active before. */
const FALLBACK_TOOLS = ['read', 'bash', 'edit', 'write'];

const APPROVE = 'Approve the plan and start';
const REFINE = 'Refine the plan';
const STAY = 'Stay in plan mode';

const PLAN_INSTRUCTIONS = `[PLAN MODE ACTIVE]
You are in plan mode: read-only exploration.

- You can read and search. Write and edit tools are unavailable, and bash only runs read-only commands.
- If a requirement is unclear, ask the user with the question tool, if you have it.

Answer with a numbered plan under a "Plan:" header, one step per item, and make no changes:

Plan:
1. First step
2. Second step`;

interface PlanState {
  enabled: boolean;
  steps: Array<string>;
  /** The tools that were active before plan mode, restored when it ends. */
  toolsBefore?: Array<string>;
}

function isPlanState(value: unknown): value is PlanState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'enabled' in value &&
    typeof value.enabled === 'boolean' &&
    'steps' in value &&
    Array.isArray(value.steps)
  );
}

function assistantText(message: {
  role: string;
  content?: unknown;
}): string | undefined {
  if (message.role !== 'assistant' || !Array.isArray(message.content)) {
    return undefined;
  }
  return message.content
    .map((block: unknown) =>
      typeof block === 'object' &&
      block !== null &&
      'type' in block &&
      block.type === 'text' &&
      'text' in block &&
      typeof block.text === 'string'
        ? block.text
        : '',
    )
    .join('\n');
}

export default function planMode(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }

  let state: PlanState = { enabled: false, steps: [] };

  pi.registerFlag('plan', {
    description: 'Start in plan mode (read-only, produces a numbered plan)',
    type: 'boolean',
    default: false,
  });

  function persist(): void {
    pi.appendEntry(STATE_ENTRY, state);
  }

  function showStatus(ctx: ExtensionContext): void {
    if (ctx.hasUI) {
      ctx.ui.setStatus(
        STATUS,
        state.enabled ? ctx.ui.theme.fg('warning', '⏸ plan') : undefined,
      );
    }
  }

  function enterTools(): void {
    state.toolsBefore ??= pi.getActiveTools();
    pi.setActiveTools(PLAN_TOOLS);
  }

  function leaveTools(): void {
    pi.setActiveTools(
      state.toolsBefore ?? [
        ...new Set([...pi.getActiveTools(), ...FALLBACK_TOOLS]),
      ],
    );
    delete state.toolsBefore;
  }

  function enable(ctx: ExtensionContext): void {
    state = { enabled: true, steps: [] };
    enterTools();
    showStatus(ctx);
    persist();
  }

  function disable(ctx: ExtensionContext): void {
    leaveTools();
    state = { enabled: false, steps: state.steps };
    showStatus(ctx);
    persist();
  }

  pi.registerCommand('plan', {
    description:
      'Toggle plan mode: read-only exploration that ends in a plan to approve',
    handler: (_args, ctx) => {
      if (!ctx.hasUI) {
        process.stdout.write(
          '/plan needs interactive mode; start with --plan to plan in print mode.\n',
        );
      } else if (state.enabled) {
        state.steps = [];
        disable(ctx);
        ctx.ui.notify('Plan mode off. Normal tools are back.', 'info');
      } else {
        enable(ctx);
        ctx.ui.notify(
          'Plan mode on: read-only. The agent will answer with a plan to approve.',
          'info',
        );
      }
      return Promise.resolve();
    },
  });

  pi.on('session_start', (_event, ctx) => {
    state = { enabled: false, steps: [] };
    for (const entry of ctx.sessionManager.getBranch()) {
      if (
        entry.type === 'custom' &&
        entry.customType === STATE_ENTRY &&
        isPlanState(entry.data)
      ) {
        state = { ...entry.data, steps: [...entry.data.steps] };
      }
    }
    if (pi.getFlag('plan') === true && !state.enabled) {
      enable(ctx);
      return;
    }
    if (state.enabled) {
      enterTools();
    }
    showStatus(ctx);
  });

  pi.on('tool_call', (event) => {
    if (!state.enabled || event.toolName !== 'bash') {
      return undefined;
    }
    const command = event.input.command;
    if (typeof command === 'string' && isReadOnlyCommand(command)) {
      return undefined;
    }
    return {
      block: true,
      reason: `Plan mode: this command is not on the read-only allowlist, so it was not run. Use read-only commands (ls, cat, git log, rg, …) to investigate, and put the change in the plan.\nCommand: ${String(command)}`,
    };
  });

  pi.on('context', (event) => {
    if (state.enabled) {
      return undefined;
    }
    return {
      messages: event.messages.filter(
        (m) => !('customType' in m && m.customType === CONTEXT_TYPE),
      ),
    };
  });

  pi.on('before_agent_start', (event) => {
    if (!state.enabled || event.messageType !== 'user') {
      return undefined;
    }
    return {
      message: {
        customType: CONTEXT_TYPE,
        content: PLAN_INSTRUCTIONS,
        display: false,
      },
    };
  });

  pi.on('agent_end', async (event, ctx) => {
    if (!state.enabled) {
      return;
    }
    const text = [...event.messages]
      .reverse()
      .map(assistantText)
      .find((t) => t !== undefined);
    const steps = extractSteps(text ?? '');
    if (steps.length === 0) {
      return;
    }
    state.steps = steps;
    persist();
    if (!ctx.hasUI) {
      return;
    }

    const choice = await ctx.ui.select(
      `Plan mode: ${steps.length} steps. What next?`,
      [APPROVE, REFINE, STAY],
    );
    if (choice === APPROVE) {
      disable(ctx);
      pi.events.emit(PLAN_APPROVED, { steps });
      pi.sendMessage(
        {
          customType: 'plan-approved',
          content: `The user approved the plan. Carry it out, step by step:\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
          display: true,
        },
        { triggerTurn: true, deliverAs: 'followUp' },
      );
    } else if (choice === REFINE) {
      const feedback = await ctx.ui.editor('How should the plan change?', '');
      if (feedback?.trim()) {
        pi.sendUserMessage(feedback.trim(), { deliverAs: 'followUp' });
      }
    }
  });
}
