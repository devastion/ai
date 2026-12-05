/** The registration body sent to `POST /v1/sessions`. Key order is part of the wire format. */
export type Session = {
  sessionId: string;
  cwd: string;
  pid: number;
  titleTag: string;
  startedAt: string;
  name?: string;
  model?: string;
};

export type QueuedEvent = {
  sessionId: string;
  type: string;
  ts: string;
  /** Built at send time, so a late feature flag still applies. */
  data?: () => Record<string, unknown>;
};

/**
 * Validated `hs-bridge.json`. `token` holds the string form of the configured token: the exact text
 * the source sent in the `Authorization` header. `features` is kept as written; read it with
 * `featureEnabled`.
 */
export type Config = { port: number; token: string; features?: unknown };

export type LoadConfig = () => Promise<Config>;

export type CommandHandler = (payload: unknown) => void | Promise<void>;
