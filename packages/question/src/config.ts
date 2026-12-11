// Options of @devastion/question: key "question" in the extensions config file. Imports TypeBox and types only, never Pi: the
// build loads this file to validate apps/agents/agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'question';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the question tool is offered to the model (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    question: Static<typeof schema>;
  }
}
