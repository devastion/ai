import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'vim';

export const schema = Type.Object(
  {
    cursorShape: Type.Boolean({
      default: true,
      description:
        'Switch the terminal cursor between a bar (Insert) and a block (Normal and Visual). Turn it off for terminals that render cursor-shape sequences badly.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    vim: Static<typeof schema>;
  }
}
