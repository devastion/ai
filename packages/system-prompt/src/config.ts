import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'system-prompt';

export const schema = Type.Object(
  {
    dropRules: Type.Array(
      Type.Object(
        {
          rule: Type.String({
            minLength: 1,
            description:
              'The exact text of a rule in the <rules> section, without the leading "- ".',
          }),
          whenTools: Type.Optional(
            Type.Array(Type.String(), {
              description:
                'Drop the rule only while one of these tools is active. Without it, the rule is always dropped.',
            }),
          ),
        },
        { additionalProperties: false },
      ),
      {
        default: [
          { rule: 'Be concise in your responses' },
          {
            rule: 'Use bash for file operations like ls, rg, find',
            whenTools: ['ffgrep', 'fffind'],
          },
        ],
        description:
          'Rules removed from the <rules> section of the system prompt.',
      },
    ),
    addRules: Type.Array(Type.String({ minLength: 1 }), {
      default: [
        'When project instructions conflict with the addendum, follow the project instructions',
      ],
      description:
        'Rules appended to the <rules> section of the system prompt.',
    }),
  },
  { additionalProperties: false },
);

export type SystemPromptOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'system-prompt': Static<typeof schema>;
  }
}
