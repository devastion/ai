import { convertToLlm, serializeConversation } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { loadConfig } from './config.ts';
import type { HandoffConfig, LoadResult } from './config.ts';
import { createBusRunner, generateBrief } from './generate.ts';
import type { Runner } from './generate.ts';
import { buildInput } from './input.ts';
import { buildSeed, buildUserMessage } from './prompt.ts';

/*
 * Resolved VERIFY items (pi 1.7.0 types, pi-subagents docs/rpc.md and dist):
 * - serializeConversation and convertToLlm are exported from '@earendil-works/pi-coding-agent'
 *   (serializeConversation(Message[]) => string; convertToLlm(AgentMessage[]) => Message[]).
 * - Tool calls are assistant content blocks `{ type: 'toolCall', name, arguments }`; read, edit
 *   and write all take `arguments.path`. Compaction entries carry `summary` and optional
 *   `details.readFiles` / `details.modifiedFiles`.
 * - ctx.ui.editor(title, prefill) resolves undefined on cancel and has no signal option, so the
 *   review step cannot be aborted from outside; it runs after generation, when nothing else is.
 * - ctx.ui.onTerminalInput(handler) gives raw input in TUI mode and returns an unsubscribe;
 *   Esc arrives as '\u001B'. The handler returns undefined so Esc is not consumed.
 * - ctx.newSession({ parentSession, setup, withSession }) => { cancelled }. `setup` receives the
 *   new SessionManager before the switch; `withSession` receives a ReplacedSessionContext
 *   (ui, sendUserMessage, notify) bound to the new session.
 * - withSession is used instead of the globalThis pending store plus a session_start handler
 *   (spec §6 step 3): the replaced context is the only safe handle after the switch, so no
 *   pending.ts exists. The handoff:from entry and the session name are written in `setup`
 *   because ReplacedSessionContext has no appendEntry and the pre-switch `pi` is stale.
 * - session_start reasons are startup | reload | new | resume | fork; not needed here.
 * - `mode` ('tui' | 'rpc' | 'json' | 'print') exists only on the context, not on `pi`.
 * - Subagent RPC over pi.events: `subagents:rpc:ping`, `subagents:rpc:spawn` { requestId, type,
 *   prompt, options } replying on `<channel>:reply:<requestId>` with { success, data: { id } } or
 *   { success: false, error }; `subagents:completed` / `subagents:failed` carry { id, result,
 *   error, status }; `subagents:rpc:consume` { requestId, agentId } is emitted synchronously in
 *   the completion handler. `options.signal` stops the subagent. No reply to ping means
 *   pi-subagents is absent. The agent `handoff-writer` is defined in agent/agents/analysis.
 */

const NOTHING = 'Nothing to hand off yet.';
const MIN_ASSISTANT_MESSAGES = 2;
const NAME_LENGTH = 40;
const ESCAPE = '\u001B';

export type Deps = {
  readonly load?: () => Promise<LoadResult>;
  /** Replaces the subagent bus runner. */
  readonly runner?: Runner;
  readonly now?: () => Date;
};

async function writeBrief(
  ctx: ExtensionCommandContext,
  config: HandoffConfig,
  prompt: string,
  runner: Runner,
): Promise<string | undefined> {
  const cancel = new AbortController();
  const offInput = ctx.ui.onTerminalInput((data) => {
    if (data === ESCAPE) {
      cancel.abort();
    }
  });
  ctx.ui.setStatus('handoff', 'writing handoff…');
  try {
    const outcome = await generateBrief({
      runner,
      prompt,
      timeoutMs: config.timeoutMs,
      cancel: cancel.signal,
    });
    if (outcome.kind === 'ok') {
      return outcome.brief;
    }
    if (outcome.kind === 'cancelled') {
      ctx.ui.notify('Handoff cancelled.', 'info');
    } else {
      ctx.ui.notify(outcome.message, 'error');
    }
    return undefined;
  } finally {
    offInput();
    ctx.ui.setStatus('handoff', undefined);
  }
}

function sessionName(focus: string): string | undefined {
  return focus === '' ? undefined : `handoff: ${focus.slice(0, NAME_LENGTH)}`;
}

function refusal(ctx: ExtensionCommandContext): string | undefined {
  if (ctx.mode !== 'tui') {
    return 'Handoff works only in the interactive terminal UI.';
  }
  return ctx.isIdle() ? undefined : 'Handoff works only while the agent is idle.';
}

async function review(
  ctx: ExtensionCommandContext,
  config: HandoffConfig,
  generated: string,
): Promise<string | undefined> {
  const brief = config.review
    ? await ctx.ui.editor('Handoff brief — edit, then save to continue', generated)
    : generated;
  if (brief === undefined || brief.trim() === '') {
    ctx.ui.notify('Handoff cancelled.', 'info');
    return undefined;
  }
  return brief.trim();
}

async function start(
  pi: ExtensionAPI,
  ctx: ExtensionCommandContext,
  details: { readonly seed: string; readonly focus: string; readonly createdAt: string },
  autoSend: boolean,
): Promise<void> {
  const { seed, focus } = details;
  const fromSessionFile = ctx.sessionManager.getSessionFile();
  const name = sessionName(focus);
  pi.appendEntry('handoff:to', { focus, createdAt: details.createdAt });
  // Nothing after this call may touch `ctx` or `pi`: both belong to the replaced session.
  await ctx.newSession({
    ...(fromSessionFile === undefined ? {} : { parentSession: fromSessionFile }),
    // oxlint-disable-next-line require-await -- pi's `setup` option must return a Promise
    setup: async (manager) => {
      manager.appendCustomEntry('handoff:from', { fromSessionFile, focus });
      if (name !== undefined) {
        manager.appendSessionInfo(name);
      }
    },
    withSession: async (next) => {
      if (autoSend) {
        next.ui.notify('Handoff sent.', 'info');
        await next.sendUserMessage(seed);
        return;
      }
      next.ui.setEditorText(seed);
      next.ui.notify('Handoff ready. Press Enter to start.', 'info');
    },
  });
}

async function run(
  pi: ExtensionAPI,
  deps: Deps,
  rawFocus: string,
  ctx: ExtensionCommandContext,
): Promise<void> {
  const refused = refusal(ctx);
  if (refused !== undefined) {
    ctx.ui.notify(refused, 'warning');
    return;
  }
  const { config, warnings } = await (deps.load ?? loadConfig)();
  if (warnings.length > 0) {
    ctx.ui.notify(warnings.join('\n'), 'warning');
  }
  const focus = rawFocus.trim();
  const input = buildInput(ctx.sessionManager.getBranch(), {
    serialize: (message) => serializeConversation(convertToLlm([message])),
    maxInputTokens: config.maxInputTokens,
  });
  if (input.assistantMessages < MIN_ASSISTANT_MESSAGES) {
    ctx.ui.notify(NOTHING, 'info');
    return;
  }
  const prompt = buildUserMessage({ focus, ...input });
  const runner = deps.runner ?? createBusRunner(pi.events);
  const generated = await writeBrief(ctx, config, prompt, runner);
  const brief = generated === undefined ? undefined : await review(ctx, config, generated);
  if (brief !== undefined) {
    const createdAt = (deps.now ?? (() => new Date()))().toISOString();
    await start(pi, ctx, { seed: buildSeed(brief), focus, createdAt }, config.autoSend);
  }
}

export function createHandoff(deps: Deps = {}): (pi: ExtensionAPI) => void {
  return (pi) => {
    pi.registerCommand('handoff', {
      description: 'Write a brief and continue in a fresh session: /handoff [focus]',
      handler: async (args, ctx) => {
        await run(pi, deps, args, ctx);
      },
    });
  };
}

/** `/handoff [focus]` summarises the session into a brief and opens a new session seeded with it. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function handoff(pi: ExtensionAPI): void {
  createHandoff()(pi);
}
