/** Makes sure no child outlives the pi process. */

type Signals = 'SIGTERM' | 'SIGHUP';

export type ProcessLike = {
  readonly pid: number;
  on: (event: string, listener: () => void) => unknown;
  off: (event: string, listener: () => void) => unknown;
  listenerCount: (event: string) => number;
  kill: (pid: number, signal: Signals) => unknown;
};

const SIGNALS: readonly Signals[] = ['SIGTERM', 'SIGHUP'];

/**
 * Registers a Node `exit` handler and SIGTERM/SIGHUP handlers that run `killAll`, which can only
 * do synchronous work. A signal handler removes itself and re-raises the signal when nobody else
 * listens, so the default action still ends the process. Returns the function that removes them.
 */
export function installExitGuards(killAll: () => void, proc: ProcessLike): () => void {
  const handlers = new Map<string, () => void>();
  function remove(): void {
    for (const [event, handler] of handlers) {
      proc.off(event, handler);
    }
    handlers.clear();
  }
  handlers.set('exit', killAll);
  for (const signal of SIGNALS) {
    handlers.set(signal, () => {
      killAll();
      remove();
      if (proc.listenerCount(signal) === 0) {
        proc.kill(proc.pid, signal);
      }
    });
  }
  for (const [event, handler] of handlers) {
    proc.on(event, handler);
  }
  return remove;
}
