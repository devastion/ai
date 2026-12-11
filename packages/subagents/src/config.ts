// Options of @devastion/subagents: key "subagents" in the extensions config file. Imports TypeBox and types only, never
// Pi: the build loads this file to validate apps/agents/agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'subagents';

export const schema = Type.Object(
  {
    maxParallel: Type.Integer({
      minimum: 1,
      default: 4,
      description:
        'How many Subagents run at once; the rest of a parallel call wait for a free slot.',
    }),
    timeoutSeconds: Type.Integer({
      minimum: 1,
      default: 600,
      description:
        'How long one Subagent may run before it is stopped and reported as failed.',
    }),
    models: Type.Object(
      {
        fast: Type.Optional(
          Type.String({
            description:
              'The model for definitions that name "model: fast", as "provider/model". Unset: the session’s current model.',
          }),
        ),
        strong: Type.Optional(
          Type.String({
            description:
              'The model for definitions that name "model: strong", as "provider/model". Unset: the session’s current model.',
          }),
        ),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'Which model each alias in a Subagent definition’s "model" field stands for.',
      },
    ),
  },
  { additionalProperties: false },
);

export type SubagentsOptions = Static<typeof schema>;

declare module '@devastion/config' {
  interface ExtensionConfigs {
    subagents: Static<typeof schema>;
  }
}
