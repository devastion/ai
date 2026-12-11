import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'notify';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the agent sends terminal notifications when it finishes or waits for you (takes effect on /reload).',
    }),
    onlyWhenUnfocused: Type.Boolean({
      default: true,
      description:
        'Notify only while the terminal is not focused. A terminal that never reports focus counts as unfocused.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    notify: Static<typeof schema>;
  }
}
