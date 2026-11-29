/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's extension API and context types are mutable platform types */
import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent';

import { defaultConfig, loadConfig } from './config.ts';
import { askDialog } from './dialog.ts';
import { askFallback } from './fallback.ts';
import { CallQueue } from './queue.ts';
import { renderCall, renderOutcome } from './render.ts';
import { buildResult, defaultAnswers, noAnswers } from './result.ts';
import type { ToolResult } from './result.ts';
import { AskUserDetailsSchema, AskUserParamsSchema } from './schema.ts';
import type { AskUserParams, Collected } from './types.ts';
import { validateParams } from './validate.ts';

/*
 * Resolved VERIFY items (pi 1.7.0 types and docs):
 * - Keybinding ids tui.select.up/down/confirm/cancel, tui.input.tab and
 *   tui.editor.cursorLeft/cursorRight exist; space and shift+tab have none (see dialog.ts).
 * - pi has no native multi-select; fallback.ts repeats `select` with a Done entry.
 * - registerTool supports `outputSchema`; `structuredContent` carries the details.
 * - select, input and custom emit ui_prompt_start/end with blockedKind / `blocked`.
 * - custom() has no signal or timeout option; dialog.ts wires both by hand.
 * - Overlap with guard dialogs is accepted: pi does not queue custom overlays and each
 *   extension keeps its own queue.
 * - Unresolved: whether foreground subagents get a UI; they take the unavailable path.
 */

const TOOL_NAME = 'ask_user';

const GUIDELINES: string[] = [
  'Use ask_user only when the answer changes correctness, scope, cost or an irreversible outcome, and you cannot find it out by reading the code, docs or running a command.',
  'Do not use ask_user for things you can verify yourself, for trivial choices with a conventional default, or for questions the user already answered in this session.',
  'Batch related questions into one ask_user call (up to 4) instead of asking one at a time.',
  'In ask_user, put your recommended option first and set recommended: true on it; give every option a one-line description of its consequence.',
  'Do not use ask_user to get approval for destructive or publishing actions; those are handled by guard.',
  'After ask_user returns, act on the answers. If status is cancelled or unavailable, follow the instruction in the result instead of asking again.',
];

type Run = {
  readonly ctx: ExtensionToolContext;
  readonly params: AskUserParams;
  readonly signal: AbortSignal | undefined;
  readonly timeoutMs: number;
};

async function collect(run: Run): Promise<Collected | 'unavailable'> {
  const { ctx, params, signal, timeoutMs } = run;
  if (!ctx.hasUI) {
    return 'unavailable';
  }
  if (signal?.aborted === true) {
    return { status: 'cancelled' };
  }
  const options = { signal, timeoutMs, context: params.context };
  const collected =
    ctx.mode === 'tui'
      ? await askDialog(ctx.ui, params.questions, options)
      : await askFallback(ctx.ui, params.questions, options);
  return collected;
}

function toResult(run: Run, outcome: Collected | 'unavailable', startedAt: number): ToolResult {
  const { questions } = run.params;
  const ms = Date.now() - startedAt;
  if (outcome === 'unavailable') {
    return buildResult('unavailable', questions, defaultAnswers(questions), ms);
  }
  if (outcome.status === 'answered') {
    return buildResult('answered', questions, outcome.answers, ms);
  }
  if (outcome.status === 'timeout') {
    return buildResult('timeout', questions, defaultAnswers(questions), ms, run.timeoutMs);
  }
  return buildResult('cancelled', questions, noAnswers(questions), ms);
}

function combine(...signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const present = signals.filter((signal) => signal !== undefined);
  return present.length === 0 ? undefined : AbortSignal.any(present);
}

/** `ask_user` asks the user structured multiple-choice questions and returns the answers. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function askUser(pi: ExtensionAPI): void {
  const queue = new CallQueue();
  let config = defaultConfig();

  pi.on('session_start', async (_event, ctx) => {
    const loaded = await loadConfig();
    ({ config } = loaded);
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
  });

  pi.registerTool({
    name: TOOL_NAME,
    label: 'Ask user',
    description:
      'Ask the user 1–4 multiple-choice questions and wait for the answers. Each question has 2–6 options; the user can also type their own answer unless allowOther is false. Returns the selected labels or the typed text per question.',
    promptSnippet:
      'ask_user: ask the user structured multiple-choice questions and get the answers back',
    promptGuidelines: GUIDELINES,
    parameters: AskUserParamsSchema,
    outputSchema: AskUserDetailsSchema,
    exposure: 'direct',
    // oxlint-disable-next-line max-params -- the callback signature is fixed by pi
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      validateParams(params);
      const run: Run = {
        ctx,
        params,
        signal: combine(signal, ctx.signal),
        timeoutMs: config.timeoutMs,
      };
      const result = await queue.run(async () => {
        const startedAt = Date.now();
        return toResult(run, await collect(run), startedAt);
      });
      return result;
    },
    renderCall: (args, theme) => renderCall(args, theme, TOOL_NAME),
    // oxlint-disable-next-line max-params -- the callback signature is fixed by pi
    renderResult: (result, options, theme, context) =>
      renderOutcome(result, options, { theme, args: context.args }),
  });
}
