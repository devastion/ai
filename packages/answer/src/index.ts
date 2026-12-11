import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import type { WizardAnswer, WizardStep } from '@devastion/ui/dialogs';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import type { Answered, Question } from './extract.ts';
import {
  answersMessage,
  EXTRACTION_PROMPT,
  parseQuestions,
} from './extract.ts';

const STATUS = 'answer';

type Model = NonNullable<ExtensionCommandContext['model']>;
type SessionEntry = ReturnType<
  ExtensionCommandContext['sessionManager']['getBranch']
>[number];
type AssistantMessage = Extract<
  Extract<SessionEntry, { type: 'message' }>['message'],
  { role: 'assistant' }
>;

function lastAssistant(
  ctx: ExtensionCommandContext,
): AssistantMessage | undefined {
  return ctx.sessionManager
    .getBranch()
    .flatMap((entry) =>
      entry.type === 'message' && entry.message.role === 'assistant'
        ? [entry.message]
        : [],
    )
    .at(-1);
}

function textOf(message: AssistantMessage): string {
  return message.content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n')
    .trim();
}

function extractionModel(ctx: ExtensionCommandContext, option: string): Model {
  if (option === '') {
    if (ctx.model === undefined) {
      throw new Error(
        'No model to read the questions with. Select a model or set answer.model.',
      );
    }
    return ctx.model;
  }
  const slash = option.indexOf('/');
  const found =
    slash === -1
      ? undefined
      : ctx.modelRegistry.find(option.slice(0, slash), option.slice(slash + 1));
  if (found === undefined) {
    throw new Error(`answer.model "${option}" is not a known model.`);
  }
  if (!ctx.modelRegistry.hasConfiguredAuth(found)) {
    throw new Error(`answer.model "${option}" has no configured credentials.`);
  }
  return found;
}

async function extract(
  ctx: ExtensionCommandContext,
  model: Model,
  reply: string,
): Promise<Array<Question>> {
  const label = `${model.provider}/${model.id}`;
  ctx.ui.setStatus(STATUS, 'Reading questions…');
  try {
    const message = await ctx.modelRegistry.complete(
      model,
      {
        systemPrompt: EXTRACTION_PROMPT,
        messages: [{ role: 'user', content: reply, timestamp: Date.now() }],
      },
      { signal: ctx.signal },
    );
    const questions = parseQuestions(textOf(message));
    if (questions === undefined) {
      throw new Error(`${label} did not return the questions as JSON.`);
    }
    return questions;
  } finally {
    ctx.ui.setStatus(STATUS, undefined);
  }
}

function wizardSteps(questions: ReadonlyArray<Question>): Array<WizardStep> {
  return questions.map((question, index): WizardStep => {
    const title = `Q${index + 1}`;
    const prompt =
      question.context === undefined
        ? question.question
        : `${question.question}\n\n${question.context}`;
    const options = question.options ?? [];
    if (options.length === 0) {
      return { kind: 'input', title, prompt };
    }
    return {
      kind: 'select',
      title,
      prompt,
      options: options.map((option) => ({ value: option, label: option })),
      other: {},
    };
  });
}

function answerText(answer: WizardAnswer | undefined): string {
  if (answer === undefined) {
    return '';
  }
  if ('text' in answer) {
    return answer.text;
  }
  if ('values' in answer) {
    return answer.values.join(', ');
  }
  return 'value' in answer ? answer.value : answer.other;
}

export default function answer(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const dialogs = createDialogs(pi, name);

  async function answerLastReply(ctx: ExtensionCommandContext): Promise<void> {
    const reply = lastAssistant(ctx);
    if (reply?.stopReason !== 'stop' || textOf(reply) === '') {
      ctx.ui.notify('No finished reply to answer.', 'warning');
      return;
    }
    const model = extractionModel(ctx, config.get().model);
    const questions = await extract(ctx, model, textOf(reply));
    if (questions.length === 0) {
      ctx.ui.notify('The last reply asks no questions.', 'info');
      return;
    }
    const answers = await dialogs.wizard(ctx, {
      title: 'Answer the questions',
      steps: wizardSteps(questions),
      signal: ctx.signal,
    });
    if (answers === undefined) {
      return;
    }
    const pairs: Array<Answered> = questions.map((question, index) => ({
      question: question.question,
      answer: answerText(answers[index]),
    }));
    const text = answersMessage(pairs);
    if (ctx.isIdle()) {
      pi.sendUserMessage(text);
    } else {
      pi.sendUserMessage(text, { deliverAs: 'followUp' });
    }
  }

  pi.registerCommand('answer', {
    description:
      'Answer the questions in the last reply: asked one by one, the answers go back to the model',
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) {
        process.stdout.write('/answer needs the interactive UI.\n');
        return;
      }
      try {
        await answerLastReply(ctx);
      } catch (error) {
        ctx.ui.notify(
          error instanceof Error ? error.message : String(error),
          'error',
        );
      }
    },
  });
}
