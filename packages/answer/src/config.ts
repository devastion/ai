import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'answer';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description: 'Whether /answer is registered (takes effect on /reload).',
    }),
    model: Type.String({
      default: '',
      description:
        'Model that extracts the questions, as provider/id; empty uses the session’s current model.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    answer: Static<typeof schema>;
  }
}
