/** Everything a detector touches outside its own process, injected so tests can fake it. */
export type DetectDeps = {
  /** Runs a command with a 5 s timeout; rejects or reports a non-zero `code` on failure. */
  readonly exec: (
    command: string,
    args: readonly string[],
  ) => Promise<{ readonly stdout: string; readonly code: number }>;
  readonly readFile: (path: string) => Promise<string>;
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly osInfo: { readonly type: string; readonly release: string };
};

export const EXEC_TIMEOUT_MS = 5000;
