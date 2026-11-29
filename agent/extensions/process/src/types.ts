import type { SpawnFn } from './job.ts';
import type { ReadyDeps } from './ready.ts';

export type ExitInfo = {
  readonly name: string;
  readonly code: number | undefined;
  readonly signal: string | undefined;
  /** The last lines of the log. */
  readonly tail: readonly string[];
  /** False when a tool call is waiting on the process and reports its exit itself. */
  readonly notify: boolean;
};

export type ManagerDeps = {
  readonly spawn: SpawnFn;
  readonly connect: ReadyDeps['connect'];
  readonly now: () => number;
  readonly env: NodeJS.ProcessEnv;
  /** `<tmpdir>/pi-process/<sessionId>` */
  readonly logDir: string;
  /** Sends `signal` to the process group `-pid`. May throw when the group is gone. */
  readonly kill: (pid: number, signal: NodeJS.Signals) => void;
};

export type ManagerHooks = {
  /** Called whenever the set of running processes changes. */
  readonly onChange: () => void;
  /** Called when a process exits without the agent having stopped it. */
  readonly onExit: (info: ExitInfo) => void;
};
