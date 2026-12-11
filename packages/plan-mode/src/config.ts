import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'plan-mode';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the /plan command and --plan flag are available (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'plan-mode': Static<typeof schema>;
  }
}
