import { defineExtensionConfig } from '@devastion/config/extension';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  cleanName,
  NAMING_PROMPT,
  namingRequest,
  promptCount,
} from './naming.ts';

const MAX_REPLY_TOKENS = 60;
const TIMEOUT_MS = 15_000;

type Model = NonNullable<ExtensionContext['model']>;

function namingModel(ctx: ExtensionContext, option: string): Model {
  if (option === '') {
    if (ctx.model === undefined) {
      throw new Error('No model to name the session with.');
    }
    return ctx.model;
  }
  const slash = option.indexOf('/');
  const found =
    slash === -1
      ? undefined
      : ctx.modelRegistry.find(option.slice(0, slash), option.slice(slash + 1));
  if (found === undefined) {
    throw new Error(`session-name.model "${option}" is not a known model.`);
  }
  if (!ctx.modelRegistry.hasConfiguredAuth(found)) {
    throw new Error(
      `session-name.model "${option}" has no configured credentials.`,
    );
  }
  return found;
}

function replyText(
  message: Awaited<ReturnType<ExtensionContext['modelRegistry']['complete']>>,
): string {
  return message.content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('');
}

function lastMessageId(ctx: ExtensionContext): string | undefined {
  return ctx.sessionManager
    .getBranch()
    .findLast((entry) => entry.type === 'message')?.id;
}

export default function extension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  let attempted = false;
  let pending: AbortController | undefined;

  const cancel = (): void => {
    pending?.abort();
    pending = undefined;
  };

  const reset = (): void => {
    cancel();
    attempted = false;
  };

  async function generate(
    ctx: ExtensionContext,
    requested: boolean,
  ): Promise<void> {
    const request = namingRequest(ctx.sessionManager.getBranch());
    if (request === undefined) {
      if (requested) {
        ctx.ui.notify('Nothing to name the session from yet.', 'info');
      }
      return;
    }
    attempted = true;
    const controller = new AbortController();
    pending = controller;
    const sessionId = ctx.sessionManager.getSessionId();
    const leafId = lastMessageId(ctx);
    try {
      const message = await ctx.modelRegistry.complete(
        namingModel(ctx, config.get().model),
        {
          systemPrompt: NAMING_PROMPT,
          messages: [{ role: 'user', content: request, timestamp: Date.now() }],
        },
        {
          maxTokens: MAX_REPLY_TOKENS,
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(TIMEOUT_MS),
          ]),
        },
      );
      if (controller.signal.aborted) {
        return;
      }
      if (message.stopReason === 'error' || message.stopReason === 'aborted') {
        throw new Error(message.errorMessage ?? 'The naming request failed.');
      }
      const sessionName = cleanName(replyText(message));
      if (sessionName === '') {
        throw new Error('The model returned no name.');
      }
      if (
        ctx.sessionManager.getSessionId() === sessionId &&
        lastMessageId(ctx) === leafId &&
        pi.getSessionName() === undefined
      ) {
        pi.setSessionName(sessionName);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const reason = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(
          `Session naming failed: ${reason} Retry with /session-name, or name it with /name.`,
          'warning',
        );
      }
    } finally {
      if (pending === controller) {
        pending = undefined;
      }
    }
  }

  pi.on('session_start', reset);
  pi.on('session_shutdown', reset);

  pi.on('agent_start', () => {
    if (pending !== undefined) {
      reset();
    }
  });

  pi.on('agent_settled', (event, ctx) => {
    if (
      ctx.mode !== 'tui' ||
      event.aborted ||
      attempted ||
      pending !== undefined ||
      pi.getSessionName() !== undefined ||
      promptCount(ctx.sessionManager.getBranch()) < config.get().afterRuns
    ) {
      return;
    }
    void generate(ctx, false);
  });

  pi.registerCommand('session-name', {
    description:
      'Generate a name for an unnamed session now; use /name to set one by hand',
    handler: async (_args, ctx) => {
      const current = pi.getSessionName();
      if (current !== undefined) {
        ctx.ui.notify(
          `Session already named: ${current}. Use /name to change it.`,
          'info',
        );
        return;
      }
      if (pending !== undefined) {
        ctx.ui.notify('The session is being named.', 'info');
        return;
      }
      await generate(ctx, true);
    },
  });
}
