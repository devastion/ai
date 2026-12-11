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
    terminal: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the terminal tool is offered to the model (takes effect on /reload). It needs tmux on PATH, not a tmux session.',
        }),
        waitTimeoutSeconds: Type.Integer({
          minimum: 1,
          default: 15,
          description:
            'How long wait polls the screen for its pattern when the model gives no timeout.',
        }),
        maxWaitSeconds: Type.Integer({
          minimum: 1,
          default: 120,
          description: 'The longest timeout the model may ask wait for.',
        }),
        readLines: Type.Integer({
          minimum: 1,
          default: 200,
          description:
            'How many lines of the screen and scrollback read returns when the model gives no count.',
        }),
        maxReadLines: Type.Integer({
          minimum: 1,
          default: 1000,
          description: 'The most lines one read or wait returns.',
        }),
        width: Type.Integer({
          minimum: 20,
          default: 200,
          description: 'The width of a new terminal session, in columns.',
        }),
        height: Type.Integer({
          minimum: 5,
          default: 50,
          description: 'The height of a new terminal session, in rows.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The terminal tool: drives interactive programs (REPLs, debuggers, TUIs) in sessions on a private tmux server.',
      },
    ),
  },
  { additionalProperties: false },
);

export type TmuxOptions = Static<typeof schema>;
export type TerminalOptions = TmuxOptions['terminal'];

declare module '@devastion/config' {
  interface ExtensionConfigs {
    tmux: Static<typeof schema>;
  }
}
