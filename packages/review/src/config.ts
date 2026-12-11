import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'review';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether /review and /end-review are registered (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    review: Static<typeof schema>;
  }
}
