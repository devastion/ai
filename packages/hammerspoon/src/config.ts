import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'hammerspoon';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the agent reports its state to the Pi Spoon in Hammerspoon 2 through hs2 (takes effect on /reload). Without hs2 on PATH it does nothing.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    hammerspoon: Static<typeof schema>;
  }
}
