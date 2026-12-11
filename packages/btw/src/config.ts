import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'btw';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the /btw commands are registered (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    btw: Static<typeof schema>;
  }
}
