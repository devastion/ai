import { defineExtensionConfig } from '@devastion/config/extension';
import { chatView } from '@devastion/ui/views';
import type { ChatReply } from '@devastion/ui/views';
import {
  buildSessionContext,
  convertToLlm,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';
import { streamAnswer } from './ask.ts';
import type { AssistantMessage, Model } from './ask.ts';
import { name, schema } from './config.ts';
import {
  ENTRY,
  RESET,
  SUMMARY_PROMPT,
  requestMessages,
  threadOf,
  transcript,
} from './thread.ts';
import type { ThreadTurn } from './thread.ts';

function requireModel(ctx: ExtensionCommandContext): Model {
  if (ctx.model === undefined) {
    throw new Error('No model selected.');
  }
  return ctx.model;
}

function sideThread(ctx: ExtensionCommandContext): Array<ThreadTurn> {
  return threadOf(ctx.sessionManager.getBranch());
}

function mainTranscript(ctx: ExtensionCommandContext): string {
  const { messages } = buildSessionContext(
    ctx.sessionManager.getBranch(),
    ctx.sessionManager.getLeafId(),
  );
  return transcript(convertToLlm(messages));
}

function textOf(message: AssistantMessage): string {
  return message.content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('')
    .trim();
}

function failureOf(message: AssistantMessage): Error | undefined {
  return message.stopReason === 'error'
    ? new Error(message.errorMessage ?? 'The model call failed.')
    : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function btw(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const openPanels = new Set<AbortController>();

  pi.on('session_shutdown', () => {
    for (const panel of openPanels) {
      panel.abort();
    }
  });

  function recordUsage(model: Model, message: AssistantMessage): void {
    pi.appendUsage({
      kind: 'btw',
      provider: model.provider,
      model: model.id,
      usage: message.usage,
    });
  }

  async function respond(
    ctx: ExtensionCommandContext,
    panel: AbortController,
    question: string,
    reply: ChatReply,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const model = requireModel(ctx);
      const messages = requestMessages(
        mainTranscript(ctx),
        sideThread(ctx),
        question,
        model,
      );
      const message = await streamAnswer(
        ctx,
        model,
        messages,
        (delta) => {
          reply.append(delta);
        },
        signal,
      );
      if (!panel.signal.aborted) {
        recordUsage(model, message);
        const failure = failureOf(message);
        if (failure !== undefined) {
          throw failure;
        }
        const answer = textOf(message);
        if (answer !== '') {
          pi.appendEntry(ENTRY, {
            question,
            answer,
            model: `${model.provider}/${model.id}`,
          });
        }
      }
      reply.finish();
    } catch (error) {
      reply.finish(messageOf(error));
    }
  }

  async function openPanel(
    ctx: ExtensionCommandContext,
    initialQuestion: string | undefined,
  ): Promise<void> {
    const panel = new AbortController();
    openPanels.add(panel);
    try {
      const shown = await chatView(ctx, {
        title: 'Side questions',
        turns: sideThread(ctx),
        ask: (question, reply, signal) => {
          void respond(
            ctx,
            panel,
            question,
            reply,
            AbortSignal.any([signal, panel.signal]),
          );
        },
        initialQuestion,
        signal: panel.signal,
      });
      if (!shown) {
        ctx.ui.notify('/btw needs the interactive UI.', 'warning');
      }
    } finally {
      openPanels.delete(panel);
    }
  }

  async function summarise(
    ctx: ExtensionCommandContext,
    model: Model,
    thread: Array<ThreadTurn>,
  ): Promise<string> {
    const message = await streamAnswer(
      ctx,
      model,
      requestMessages(mainTranscript(ctx), thread, SUMMARY_PROMPT, model),
      () => undefined,
      ctx.signal,
    );
    recordUsage(model, message);
    const failure = failureOf(message);
    if (failure !== undefined) {
      throw failure;
    }
    return textOf(message);
  }

  pi.registerCommand('btw', {
    description:
      'Ask a side question in a panel that does not change the conversation',
    handler: (args, ctx) => openPanel(ctx, args.trim() || undefined),
  });

  pi.registerCommand('btw:new', {
    description: 'Start a fresh side-question thread, then ask as /btw',
    handler: (args, ctx) => {
      pi.appendEntry(RESET);
      return openPanel(ctx, args.trim() || undefined);
    },
  });

  pi.registerCommand('btw:inject', {
    description: 'Hand the side-question thread back to the main conversation',
    handler: async (_args, ctx) => {
      const thread = sideThread(ctx);
      if (thread.length === 0) {
        ctx.ui.notify('No side questions to hand back.', 'info');
        return;
      }
      let summary: string;
      try {
        summary = await summarise(ctx, requireModel(ctx), thread);
      } catch (error) {
        ctx.ui.notify(messageOf(error), 'error');
        return;
      }
      const text = `Summary of my side questions:\n\n${summary}`;
      if (ctx.isIdle()) {
        pi.sendUserMessage(text);
      } else {
        pi.sendUserMessage(text, { deliverAs: 'followUp' });
      }
      pi.appendEntry(RESET);
    },
  });
}
