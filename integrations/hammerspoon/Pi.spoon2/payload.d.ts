// The message the hammerspoon extension sends to the Spoon (`hs.spoons.Pi.handle(payload)`), one per Agent state change
// and as a heartbeat while an agent works or waits.

/** An Agent state, or `ended` when the session is gone. */
export type PayloadState = 'working' | 'waiting' | 'done' | 'idle' | 'ended';

export interface AgentPayload {
  /** Identifies one agent session for as long as it runs. */
  id: string;
  state: PayloadState;
  /** The session's working directory. */
  cwd: string;
  /** The agent's process id. */
  pid: number;
  /** When the extension sent the message, in milliseconds since the epoch. */
  at: number;
  /** The tmux pane the agent runs in (`$TMUX_PANE`), when it runs in tmux. */
  tmuxPane?: string;
  /** The tmux server's socket path (the first field of `$TMUX`). */
  tmuxSocket?: string;
  /** The absolute path of the tmux binary, which the Spoon runs to switch to the pane. */
  tmuxBin?: string;
  /** The bundle id of the terminal app the agent runs in (`$__CFBundleIdentifier`). */
  bundleId?: string;
}
