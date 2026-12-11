// The message the hammerspoon extension sends to the Spoon (`hs.spoons.Pi.handle(payload)`), one per Agent state change
// and as a heartbeat while an agent works or waits.

/** An Agent state, or `ended` when the session is gone. */
export type PayloadState = 'working' | 'waiting' | 'done' | 'idle' | 'ended';

/** The kind of dialog the agent waits for. */
export type PayloadWaitKind =
  | 'select'
  | 'multiSelect'
  | 'confirm'
  | 'input'
  | 'editor'
  | 'wizard';

/** What the agent waits for, sent only while `waiting`. */
export interface PayloadWait {
  kind: PayloadWaitKind;
  /** The dialog's title, or its summary when it has one. */
  summary: string;
}

export interface AgentPayload {
  /** Identifies one agent session for as long as it runs. */
  id: string;
  state: PayloadState;
  /** The session's display name, when it has one. */
  name?: string;
  /** The dialog the agent waits for, while `waiting`. */
  wait?: PayloadWait;
  /** The first line of the last reply (at most 200 characters), sent with `done`. */
  last?: string;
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
  /** Who reports the agent: `pilot` for a PiPilot project, which has no terminal. Absent for a terminal Pi. */
  source?: string;
  /** The bundle id of the terminal app the agent runs in (`$__CFBundleIdentifier`). */
  bundleId?: string;
}
