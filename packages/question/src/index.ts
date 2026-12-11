// The question tool: the model asks the user a structured question (single choice, multiple choice or free text) and
// gets the answer as the tool result. Without a UI (print and JSON mode) it tells the model to proceed on its best
// assumption. Options: src/config.ts.
import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { ask, noUserReply } from './ask.ts';
import { name, schema } from './config.ts';

const parameters = Type.Object({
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
});

export default function question(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }

  pi.registerTool({
    name: 'question',
    label: 'Question',
    description:
      'Ask the user a question and wait for the answer: pick one option, pick several, or type free text. The answer is the tool result.',
    promptSnippet: 'Ask the user a question with options or free text',
    promptGuidelines: [
      'Use question when a requirement is ambiguous or a decision is the user’s to make, instead of guessing. Offer options when the answers are few.',
      'If question reports that no user is available, proceed on your best assumption and say so in your reply.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (ctx.hasUI) {
        // For extensions that tell the user something waits for them (status bar, notifications).
        pi.events.emit('user:blocked', {
          source: name,
          summary: params.prompt,
        });
      }
      const reply = ctx.hasUI
        ? await ask(ctx.ui, params, signal)
        : noUserReply();
      return {
        content: [{ type: 'text', text: reply.text }],
        details: reply.details,
      };
    },
  });
}
