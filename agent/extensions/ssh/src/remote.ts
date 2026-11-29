/* oxlint-disable typescript/prefer-readonly-parameter-types -- Remote holds a Transport, a mutable class instance */
import type { OpsContext } from './ops/context.ts';
import { mapPath } from './paths.ts';
import type { RemoteState } from './status.ts';
import type { Transport } from './transport.ts';

/** An active connection, as the tools see it. */
export type Remote = {
  readonly transport: Transport;
  readonly state: RemoteState;
  /** `ctx.cwd` at connect time. */
  readonly localCwd: string;
  readonly operationTimeoutMs: number;
};

export function remoteMap(remote: Remote): (path: string) => string {
  const context = { localCwd: remote.localCwd, remoteCwd: remote.state.path };
  return (path) => mapPath(path, context);
}

/** `cwd` may already be a remote path, so it must not go through the local-cwd prefix rule again. */
export function remoteCwdMap(remote: Remote): (path: string) => string {
  const map = remoteMap(remote);
  return (path) => (path === remote.state.path ? path : map(path));
}

export function opsContext(remote: Remote, signal: AbortSignal | undefined): OpsContext {
  return {
    transport: remote.transport,
    map: remoteMap(remote),
    signal,
    timeoutMs: remote.operationTimeoutMs,
    tools: new Set(remote.state.tools),
  };
}
