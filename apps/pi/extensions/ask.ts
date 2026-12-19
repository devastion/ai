import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

import { choose } from '../lib/ui/choose.ts';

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
const customLength = Type.String({ minLength: 1, maxLength: 2000 });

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

        const pick = async (item: (typeof questions)[number]) => {
          const choice = await choose(ctx, item.question, item.options, {
            signal,
          });
          if (signal?.aborted || choice.kind !== 'choice') {
            return { cancelled: true } as const;
          }
          const option =
            choice.values.length === 1
              ? item.options[choice.values[0] ?? -1]
              : undefined;
          return { cancelled: false, option } as const;
        };
        const picked: Array<string> = [];
        for (const item of questions) {
          const choice = await pick(item);
          if (choice.cancelled) {
            return result('cancelled', 'No answer submitted.');
          }
          if (choice.option === undefined) {
            return result(
              'invalid',
              'The dialog returned an unoffered choice.',
            );
          }
          picked.push(choice.option);
        }
        const summary = () =>
          questions.map((item, index) => `${item.question}: ${picked[index]}`);
        for (;;) {
          const answers = summary();
          const review = await choose(
            ctx,
            'Review your answers',
            [...answers, 'Submit answers'],
            { signal },
          );
          if (signal?.aborted || review.kind !== 'choice') {
            return result('cancelled', 'Answers were not submitted.');
          }
          const index = review.values[0] ?? -1;
          if (index === answers.length) {
            break;
          }
          const item = questions[index];
          if (!item) {
            return result(
              'invalid',
              'The dialog returned an unoffered choice.',
            );
          }

          const choice = await pick(item);
          if (signal?.aborted) {
            return result('cancelled', 'Answers were not submitted.');
          }
          if (!choice.cancelled && choice.option !== undefined) {
            picked[index] = choice.option;
          }
        }
        const answers = summary();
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

      let comment = '';
      function finish(status: 'selected' | 'custom', answers: Array<string>) {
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
      while (!signal?.aborted) {
        const selected = await choose(
          ctx,
          question?.trim() ?? 'Choose an option',
          choices,
          { multiple: Boolean(multiple), freeform: true, signal },
        );
        if (signal?.aborted || selected.kind === 'cancel') {
          break;
        }
        if (selected.kind === 'text') {
          if (
            !Check(customLength, selected.value) ||
            !multilineText.test(selected.value)
          ) {
            return result(
              'invalid',
              'Use nonblank text of at most 2,000 characters; line breaks are allowed.',
            );
          }
          if (selected.purpose === 'custom') {
            return finish('custom', [selected.value]);
          }
          comment = selected.value;
          continue;
        }
        const answers = selected.values
          .map((index) => choices[index])
          .filter((value): value is string => value !== undefined);
        if (!answers.length) {
          return result('invalid', 'The dialog returned no offered choice.');
        }
        return finish('selected', answers);
      }
      if (!signal?.aborted) {
        ctx.abort();
      }
      return result('cancelled', 'No answer submitted.');
    },
  });
}
