import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

import { customAnswerLimit } from '../lib/ui/choice-dialog.ts';
import { choose } from '../lib/ui/choose.ts';
import { questionFlow } from '../lib/ui/question-flow.ts';

const singleLine = new RegExp(
  String.raw`^[^\u0000-\u001f\u007f-\u009f\u2028\u2029]+$`,
  'u',
);
const multilineText = new RegExp(
  String.raw`^(?:[^\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]|\n)+$`,
  'u',
);
const parameters = Type.Object(
  {
    question: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 300,
        pattern: singleLine.source,
      }),
    ),
    questions: Type.Optional(
      Type.Array(
        Type.Object(
          {
            question: Type.String({
              minLength: 1,
              maxLength: 300,
              pattern: singleLine.source,
            }),
            options: Type.Array(
              Type.String({
                minLength: 1,
                maxLength: 120,
                pattern: singleLine.source,
              }),
              { minItems: 2, maxItems: 8 },
            ),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 5 },
      ),
    ),
    multiple: Type.Optional(
      Type.Boolean({ description: 'Allow several choices.' }),
    ),
    options: Type.Optional(
      Type.Array(
        Type.String({
          minLength: 1,
          maxLength: 120,
          pattern: singleLine.source,
        }),
        {
          minItems: 2,
          maxItems: 8,
          uniqueItems: true,
        },
      ),
    ),
  },
  { additionalProperties: false },
);
const customLength = Type.String({
  minLength: 1,
  maxLength: customAnswerLimit,
});

type Status = 'selected' | 'custom' | 'cancelled' | 'unavailable' | 'invalid';

function result(status: Status, text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    details: { status },
    ...(status === 'cancelled' && { terminate: true }),
  };
}

export default function ask(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'ask',
    label: 'Ask the user',
    description:
      'Ask the user one question with two to eight choices, or up to five related questions in sequence. Users can add a comment. If no dialog UI is available, ask in chat. An answer is not permission to run a command or bypass an approval.',
    parameters,
    executionMode: 'sequential',
    async execute(
      _id,
      { question, questions, options, multiple },
      signal,
      _update,
      ctx,
    ) {
      if (questions?.length) {
        if (ctx.mode !== 'tui') {
          return result(
            'unavailable',
            'Interactive choice dialogs require the TUI. Ask the user in chat.',
          );
        }
        const picked = await questionFlow(ctx, questions, signal);
        if (signal?.aborted || !picked) {
          return result('cancelled', 'Answers were not submitted.');
        }
        const answers = questions.map(
          (item, index) =>
            `${item.question}: ${item.options[picked[index] ?? -1] ?? ''}`,
        );
        return {
          content: [
            {
              type: 'text' as const,
              text: `User answered:\n${answers.join('\n')}`,
            },
          ],
          details: { status: 'selected', answers },
        };
      }
      if (signal?.aborted) {
        return result('cancelled', 'Question interrupted.');
      }
      if (ctx.mode !== 'tui') {
        return result(
          'unavailable',
          'Interactive choice dialogs require the TUI. Ask the user in chat.',
        );
      }

      const choices = (options ?? []).map((option) => option.trim());
      if (
        !question?.trim() ||
        !options ||
        choices.includes('') ||
        new Set(choices).size !== choices.length
      ) {
        return result(
          'invalid',
          'Provide a nonblank question and distinct, nonblank choices.',
        );
      }

      const invalidText =
        'Use nonblank text of at most 2,000 characters; line breaks are allowed.';
      const validText = (text: string) =>
        Check(customLength, text) && multilineText.test(text);

      function finish(
        status: 'selected' | 'custom',
        answers: Array<string>,
        comment?: string,
      ) {
        const answer = answers.join('; ');
        const text = `${status === 'custom' ? 'User wrote' : 'User chose'}: ${answer}`;
        return {
          content: [
            {
              type: 'text' as const,
              text: comment ? `${text}\nComment: ${comment}` : text,
            },
          ],
          details: {
            status,
            answer,
            ...(multiple && { answers }),
            ...(comment && { comment }),
          },
        };
      }

      const selected = await choose(ctx, question.trim(), choices, {
        multiple: Boolean(multiple),
        freeform: true,
        signal,
      });
      if (signal?.aborted || selected.kind === 'cancel') {
        if (!signal?.aborted) {
          ctx.abort();
        }
        return result('cancelled', 'No answer submitted.');
      }
      if (selected.kind === 'custom') {
        if (!validText(selected.value)) {
          return result('invalid', invalidText);
        }
        return finish('custom', [selected.value]);
      }
      const answers = selected.values
        .map((index) => choices[index])
        .filter((value): value is string => value !== undefined);
      if (!answers.length) {
        return result('invalid', 'The dialog returned no offered choice.');
      }
      if (selected.comment !== undefined && !validText(selected.comment)) {
        return result('invalid', invalidText);
      }
      return finish('selected', answers, selected.comment);
    },
  });
}
