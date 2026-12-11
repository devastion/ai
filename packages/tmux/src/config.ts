import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'tmux';

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the agent shows its state in the @pi_state option of its tmux window (takes effect on /reload). Outside tmux it does nothing.',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    tmux: Static<typeof schema>;
  }
}
