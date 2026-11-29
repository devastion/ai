import type { Transport } from '../transport.ts';

/** What every remote operation needs. A fresh one is built per tool call so `signal` reaches the ssh child. */
export type OpsContext = {
  readonly transport: Transport;
  /** Maps a tool input path to a remote path (`mapPath` bound to the connection). */
  readonly map: (path: string) => string;
  readonly signal: AbortSignal | undefined;
  readonly timeoutMs: number;
  /** Commands the probe found on the remote. */
  readonly tools: ReadonlySet<string>;
};

export function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}
