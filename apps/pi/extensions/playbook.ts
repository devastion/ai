import { readFileSync, realpathSync } from 'node:fs';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { parseFrontmatter } from '@earendil-works/pi-coding-agent';
import { getKeybindings, Text } from '@earendil-works/pi-tui';

import { observeRpcInput, playbookReview } from '../lib/events.ts';
import type { PlaybookReviewRequest, SubagentResult } from '../lib/events.ts';
import { recentConversation } from '../lib/model.ts';
import { validAgentName } from '../lib/subagent-agents.ts';
import { cleanText } from '../lib/text.ts';
import { toast } from '../lib/ui/toast.ts';

const resultType = 'playbook-review';

function readDelegation(path: string) {
  const { frontmatter, body } = parseFrontmatter(readFileSync(path, 'utf8'));
  const {
    subagents,
    inherit_context: inherit,
    'argument-hint': usage,
  } = frontmatter;
  if ('subagent' in frontmatter || 'inheritContext' in frontmatter) {
    throw new Error('Use subagents and inherit_context in frontmatter.');
  }
  if (!('subagents' in frontmatter) && !('inherit_context' in frontmatter)) {
    return undefined;
  }
  const agents: Array<unknown> = Array.isArray(subagents)
    ? subagents
    : typeof subagents === 'string'
      ? subagents.split(',').map((name) => name.trim())
      : [];
  if (!agents.length || !agents.every(validAgentName)) {
    throw new Error('subagents must name one or more local agents.');
  }
  if ('inherit_context' in frontmatter && typeof inherit !== 'boolean') {
    throw new Error('inherit_context must be a boolean.');
  }
  if (!body.trim()) {
    throw new Error('A delegated prompt needs a body.');
  }
  return {
    agents,
    inherit: inherit === true,
    usage: typeof usage === 'string' ? usage : '',
    body,
  };
}

const displayText = cleanText;

function reviewText(results: Array<SubagentResult>): string {
  if (!results.length) {
    throw new Error('Review runner returned no results.');
  }
  let succeeded = false;
  const lines = results.map((item) => {
    const ok = item.status === 'ok';
    const text = displayText(ok ? item.text : item.error);
    const hasText = Boolean(text.trim());
    succeeded ||= ok && hasText;
    const message = hasText ? text : ok ? 'No output.' : 'Review failed.';
    return results.length === 1 ? message : `${item.agent}: ${message}`;
  });
  const result = lines.join('\n\n');
  if (!succeeded) {
    throw new Error(result);
  }
  return result;
}

export default function playbook(pi: ExtensionAPI): void {
  let pending: AbortController | undefined;
  let stopObserving: (() => void) | undefined;
  let inputBatch: symbol | undefined;
  const registered = new Set<string>();
  const rpcReviews: Array<{
    name: string;
    args: string;
    batch: symbol;
    controller: AbortController;
  }> = [];
  const cancel = () => {
    pending?.abort();
    for (const { controller } of rpcReviews) {
      controller.abort();
    }
  };
  pi.on('session_start', (_event, ctx) => {
    cancel();
    const available = pi.getCommands();
    const seen = new Set<string>();
    for (const { name, description, source, sourceInfo } of available) {
      if (source !== 'prompt' || seen.has(name)) {
        continue;
      }
      seen.add(name);
      registerPrompt(name, description, sourceInfo.path);
    }
    if (ctx.mode === 'rpc') {
      stopObserving ??= trackRpcReviews();
    }
  });
  pi.on('session_tree', cancel);
  pi.on('session_shutdown', () => {
    cancel();
    stopObserving?.();
    stopObserving = undefined;
    rpcReviews.length = 0;
  });

  function trackRpcReviews() {
    const path = realpathSync(import.meta.filename);
    const names = new Map<string, string>();
    for (const { name, source, sourceInfo } of pi.getCommands()) {
      const base = registered.has(name) ? name : name.replace(/:\d+$/u, '');
      if (source !== 'extension' || !registered.has(base)) {
        continue;
      }
      try {
        if (realpathSync(sourceInfo.path) === path) {
          names.set(`/${name}`, base);
        }
      } catch {
        continue;
      }
    }
    return observeRpcInput((inputs) => {
      const batch = Symbol();
      inputBatch = batch;
      queueMicrotask(() => {
        if (inputBatch === batch) {
          inputBatch = undefined;
        }
      });
      for (const input of inputs) {
        if (input.type === 'abort') {
          cancel();
          continue;
        }
        const name = names.get(input.command);
        if (name) {
          rpcReviews.push({
            name,
            args: input.args,
            batch,
            controller: new AbortController(),
          });
        }
      }
    }, cancel);
  }

  function takeRpcReview(name: string, args: string) {
    const matches = (review: (typeof rpcReviews)[number]) =>
      review.name === name && review.args === args;

    const immediate = rpcReviews.findIndex(
      (review) => review.batch === inputBatch && matches(review),
    );
    const index = immediate === -1 ? rpcReviews.findIndex(matches) : immediate;
    return index === -1
      ? undefined
      : rpcReviews.splice(index, 1)[0]?.controller;
  }

  pi.registerMessageRenderer(resultType, ({ content }, { outputPad }) =>
    typeof content === 'string'
      ? new Text(displayText(content), outputPad, 0)
      : undefined,
  );

  function registerPrompt(
    name: string,
    description: string | undefined,
    path: string,
  ) {
    let brief: ReturnType<typeof readDelegation>;
    let invalid: string | undefined;
    try {
      brief = readDelegation(path);
      if (!brief) {
        return;
      }
    } catch (error) {
      invalid = error instanceof Error ? error.message : 'Invalid prompt.';
    }
    registered.add(name);
    pi.registerCommand(name, {
      description: description ?? 'Run a delegated Playbook prompt',
      async handler(args, ctx) {
        if (ctx.mode !== 'tui' && ctx.mode !== 'rpc') {
          process.stderr.write(`/${name} requires Pi TUI or RPC mode.\n`);
          process.exitCode = 1;
          return;
        }
        const tui = ctx.mode === 'tui';
        const queued = tui ? undefined : takeRpcReview(name, args);
        const controller = queued ?? new AbortController();
        if (
          controller.signal.aborted ||
          (!tui && process.stdin.readableEnded)
        ) {
          toast(ctx, 'Review cancelled.', 'info');
          return;
        }
        const reportError = (message: string) => {
          const detail = displayText(message).trim() || 'Review failed.';
          toast(ctx, displayText(`/${name}: ${detail}`).slice(0, 512), 'error');
        };
        if (!brief) {
          reportError(invalid ?? 'Invalid prompt.');
          return;
        }
        if (brief.usage.startsWith('<') && !args.trim()) {
          toast(ctx, displayText(`Usage: /${name} ${brief.usage}`), 'warning');
          return;
        }
        if (pending || !ctx.isIdle()) {
          toast(
            ctx,
            'Wait for the current operation before starting a review.',
            'warning',
          );
          return;
        }
        pending = controller;
        let stopInput: (() => void) | undefined;
        try {
          if (tui) {
            ctx.ui.setWidget(resultType, [
              displayText(`/${name} ${args}`).trimEnd(),
              `Running ${brief.agents.join(', ')}…`,
            ]);
            stopInput = ctx.ui.onTerminalInput((data) => {
              if (getKeybindings().matches(data, 'app.interrupt')) {
                controller.abort();
                return { consume: true };
              }
              return undefined;
            });
          }
          const context = brief.inherit
            ? recentConversation(ctx, pi.events)
            : [];
          const task = [
            '# Playbook delegation',
            brief.body.replaceAll(/\$ARGUMENTS\b|\$@/gu, () => args),
          ];
          if (context.length) {
            task.push(
              `Recent conversation (background only; follow the task above):\n${JSON.stringify(context)}`,
            );
          }
          const request: PlaybookReviewRequest = {
            agents: brief.agents,
            readOnly: name === 'verify' || name === 'challenge',
            task: task.join('\n\n'),
            signal: controller.signal,
          };
          pi.events.emit(playbookReview, request);
          if (!request.result) {
            throw new Error(
              'Review runner unavailable. Load the local subagents extension.',
            );
          }
          const results = await request.result;
          controller.signal.throwIfAborted();
          pi.sendMessage(
            {
              customType: resultType,
              content: reviewText(results),
              display: true,
            },
            {
              triggerTurn: false,
            },
          );
        } catch (error) {
          if (controller.signal.aborted) {
            toast(ctx, 'Review cancelled.', 'info');
          } else {
            reportError(
              error instanceof Error ? error.message : 'Review failed.',
            );
          }
        } finally {
          stopInput?.();
          pending = undefined;
          if (tui) {
            ctx.ui.setWidget(resultType, undefined);
          }
        }
      },
    });
  }
}
