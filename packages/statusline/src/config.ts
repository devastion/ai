import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'statusline';

export const schema = Type.Object(
  {
    ascii: Type.Boolean({
      default: false,
      description:
        'Draw the statusline with plain ASCII characters instead of Unicode symbols, for fonts that lack them.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    statusline: Static<typeof schema>;
  }
}
