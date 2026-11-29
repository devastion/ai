/** `subagent-done` is a known kind but nothing emits it yet: pi-subagents' event payload is unverified. */
export const KINDS = ['done', 'aborted', 'error', 'waiting', 'subagent-done'] as const;
export type Kind = (typeof KINDS)[number];

export const TERMINAL_SETTINGS = ['auto', 'osc9', 'osc777', 'osc99', 'bell', 'off'] as const;
export type TerminalSetting = (typeof TERMINAL_SETTINGS)[number];

export const DESKTOP_SETTINGS = ['auto', 'on', 'off'] as const;
export type DesktopSetting = (typeof DESKTOP_SETTINGS)[number];

export type NotifyConfig = {
  readonly events: Readonly<Record<Kind, boolean>>;
  readonly minDurationSec: number;
  readonly promptDelayMs: number;
  readonly rateLimitSec: number;
  readonly onlyWhenUnfocused: boolean;
  readonly terminal: TerminalSetting;
  readonly desktop: DesktopSetting;
  readonly ntfy: { readonly url: string; readonly includeSummary: boolean };
};

export type Message = {
  readonly title: string;
  /** Event line, plus the summary line on a new line. For the terminal and desktop channels. */
  readonly body: string;
  /** The event line alone. Pushed by default, because the summary can hold project text. */
  readonly pushBody: string;
};

export type Env = Readonly<Record<string, string | undefined>>;
