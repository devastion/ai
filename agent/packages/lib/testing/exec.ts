import type { ExecResult } from '@earendil-works/pi-coding-agent';

/** One call a test double of `pi.exec` received. */
export type ExecCall = {
  command: string;
  args: string[];
  options: { cwd?: string; signal?: AbortSignal; timeout?: number } | undefined;
};

/** Decides the reply to an `ExecCall`. */
export type Responder = (call: ExecCall) => ExecResult | Promise<ExecResult>;

/** The part of an exec reply that status-style extensions read. */
export type ExecReply = { stdout: string; stderr: string; code: number };
