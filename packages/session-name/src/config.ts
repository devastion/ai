import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'session-name';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether unnamed sessions are named automatically and /session-name is registered (takes effect on /reload).',
    }),
    afterRuns: Type.Integer({
      default: 2,
      minimum: 1,
      description:
        'Number of prompts on the current branch after which an unnamed session is named.',
    }),
    model: Type.String({
      default: '',
      description:
        'Model that writes the name, as provider/id; empty uses the session’s current model.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'session-name': Static<typeof schema>;
  }
}
