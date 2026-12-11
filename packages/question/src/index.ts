import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { ask, noUserReply } from './ask.ts';
import { name, schema } from './config.ts';

const questionSchema = Type.Object({
  prompt: Type.String({ description: 'The question to show the user.' }),
  options: Type.Optional(
    Type.Array(Type.String(), {
      description:
        'The choices. Leave out for a free-text question the user types an answer to.',
    }),
  ),
  multiple: Type.Optional(
    Type.Boolean({
      description:
        'Let the user select several options (default false: exactly one).',
    }),
  ),
  allowOther: Type.Optional(
    Type.Boolean({
      description:
        'Let the user write their own answer next to the options (default true).',
    }),
  ),
  label: Type.Optional(
    Type.String({
      description:
        'A short tab label when you ask several questions, such as "Database" (default Q1, Q2, …).',
    }),
  ),
});

const parameters = Type.Object({
  questions: Type.Array(questionSchema, {
    minItems: 1,
    description:
      'One question, or several related ones the user answers in one dialog.',
  }),
});

export default function question(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const dialogs = createDialogs(pi, name);

  pi.registerTool({
    name: 'question',
    label: 'Question',
    description:
      'Ask the user one or more questions and wait for the answers: pick one option, pick several, or type free text. Several questions share one dialog. The answers are the tool result.',
    promptSnippet: 'Ask the user questions with options or free text',
    promptGuidelines: [
      'Use question when a requirement is ambiguous or a decision is the user’s to make, instead of guessing. Offer options when the answers are few.',
      'Ask related questions together in one question call instead of one call each.',
      'If question reports that no user is available, proceed on your best assumption and say so in your reply.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const reply = ctx.hasUI
        ? await ask(dialogs, ctx, params.questions, signal)
        : noUserReply();
      return {
        content: [{ type: 'text', text: reply.text }],
        details: reply.details,
      };
    },
  });
}
