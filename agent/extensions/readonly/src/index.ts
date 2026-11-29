import {
  completeSubcommands,
  READONLY_STATUS_EVENT,
  READONLY_STATUS_REQUEST_EVENT,
  warnUser,
} from '@devastion/pi-lib';
import type { LoadedJson } from '@devastion/pi-lib/config';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { KeyId } from '@earendil-works/pi-tui';
import { Value } from 'typebox/value';

import { loadConfig } from './config.ts';
import type { ReadonlyConfig } from './config.ts';
import { PlanSchema, renderPlanMarkdown } from './plan.ts';
import type { Plan } from './plan.ts';
import { createEnv, enter, followBranch, latestPlanEntry, leave } from './state.ts';
import type { Env } from './state.ts';
import { registerSubmitPlan } from './submit.ts';
import { gateToolCall } from './tools.ts';

export { PLAN_ENTRY, STATE_ENTRY } from './state.ts';
export { SUBMIT_TOOL } from './tools.ts';

const SUBCOMMANDS = [
  { value: 'on', description: 'Turn plan mode on' },
  { value: 'off', description: 'Turn plan mode off' },
  { value: 'status', description: 'Show the mode and the calls it blocked' },
  { value: 'show', description: 'Show the latest submitted plan' },
] as const;

const PROMPT = `<readonly>
Plan mode is on. You can read and search but not change files, run builds, or start agents that write. Explore what you need, ask the user (ask_user) for decisions only they can make, then call submit_plan. Never say you changed something. Don't write code beyond short snippets that illustrate a step.
</readonly>`;

const SHOWN_BLOCKED = 5;

export type Deps = {
  /** Reads the global config; the default reads `<agent dir>/readonly.json`. */
  readonly loadConfig: (path?: string) => Promise<LoadedJson<ReadonlyConfig>>;
};

export function realDeps(): Deps {
  return { loadConfig };
}

function templateName(text: string): string | undefined {
  const match = /^\/(?<name>[^\s/]+)(?:\s|$)/u.exec(text);
  return match?.groups?.['name'];
}

function toggle(env: Env, ctx: ExtensionContext): void {
  if (env.mode.active) {
    leave(env, ctx);
    ctx.ui.notify('Plan mode off', 'info');
  } else {
    enter(env, ctx);
    ctx.ui.notify('Plan mode on', 'info');
  }
}

function statusText(env: Env): string {
  const lines = [`Plan mode is ${env.mode.active ? 'on' : 'off'}`];
  const recent = env.mode.blocked.slice(-SHOWN_BLOCKED);
  if (recent.length > 0) {
    lines.push('Blocked calls:', ...recent.map((call) => `- ${call.tool}: ${call.reason}`));
  }
  return lines.join('\n');
}

function isPlan(value: unknown): value is Plan {
  // oxlint-disable-next-line new-cap -- TypeBox's `Value.Check` is a capitalised function
  return Value.Check(PlanSchema, value);
}

function showPlan(ctx: ExtensionContext): void {
  const entry = latestPlanEntry(ctx.sessionManager.getBranch());
  const decision = entry?.['decision'];
  if (entry === undefined || !isPlan(entry)) {
    ctx.ui.notify('No plan has been submitted on this branch.', 'info');
    return;
  }
  ctx.ui.notify(`${renderPlanMarkdown(entry)}\nDecision: ${String(decision)}`, 'info');
}

function runCommand(env: Env, args: string, ctx: ExtensionContext): void {
  switch (args.trim()) {
    case '': {
      toggle(env, ctx);
      return;
    }
    case 'on': {
      enter(env, ctx);
      ctx.ui.notify('Plan mode on', 'info');
      return;
    }
    case 'off': {
      leave(env, ctx);
      ctx.ui.notify('Plan mode off', 'info');
      return;
    }
    case 'status': {
      ctx.ui.notify(statusText(env), 'info');
      return;
    }
    case 'show': {
      showPlan(ctx);
      return;
    }
    default: {
      ctx.ui.notify('Usage: /readonly [on|off|status|show]', 'warning');
    }
  }
}

/**
 * A session mode for planning: read-only tools, a bash allowlist and a subagent allowlist, until
 * the model calls `submit_plan` and the user approves. The `tool_call` gate is the authority; the
 * active tool list only steers the model. It is a guardrail, not a sandbox.
 */
export async function createReadonlyMode(pi: ExtensionAPI, deps: Deps): Promise<void> {
  const { config, warnings } = await deps.loadConfig();
  const env = createEnv(pi, config);
  let warned = false;

  pi.registerFlag('plan', { description: 'Start in plan mode', type: 'boolean' });
  registerSubmitPlan(env);

  pi.on('session_start', (event, ctx) => {
    if (!warned) {
      warned = true;
      for (const warning of warnings) {
        warnUser(ctx, warning);
      }
    }
    followBranch(env, ctx);
    if (event.reason === 'startup' && pi.getFlag('plan') === true) {
      enter(env, ctx);
    }
  });
  pi.on('session_tree', (_event, ctx) => {
    followBranch(env, ctx);
  });
  pi.on('input', (event, ctx) => {
    const name = templateName(event.text);
    if (name !== undefined && config.autoOnTemplates.includes(name) && !env.mode.active) {
      enter(env, ctx);
      ctx.ui.notify('Plan mode on', 'info');
    }
    return { action: 'continue' };
  });
  pi.on('before_agent_start', (event) =>
    env.mode.active ? { systemPrompt: `${event.systemPrompt}\n\n${PROMPT}` } : undefined,
  );

  pi.registerCommand('readonly', {
    description: 'Plan mode: /readonly [on|off|status|show]',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await Promise.resolve();
      runCommand(env, args, ctx);
    },
  });
  // SAFETY: the shortcut was checked against the key syntax when the config was read.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- KeyId is a template type; the syntax check is a regex
  pi.registerShortcut(config.shortcut as KeyId, {
    description: 'Toggle plan mode',
    handler: (ctx) => {
      toggle(env, ctx);
    },
  });

  pi.events.on(READONLY_STATUS_REQUEST_EVENT, () => {
    pi.events.emit(READONLY_STATUS_EVENT, { active: env.mode.active });
  });

  // Last, so the gate sees a call after the other extensions' handlers have run.
  pi.on('tool_call', (event) => gateToolCall(env, event));
}

/** Plan mode: read-only exploration, then `submit_plan` for approval. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default async function readonlyMode(pi: ExtensionAPI): Promise<void> {
  await createReadonlyMode(pi, realDeps());
}
