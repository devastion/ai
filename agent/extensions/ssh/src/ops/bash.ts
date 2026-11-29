/* oxlint-disable typescript/prefer-readonly-parameter-types -- the transport is a mutable class instance */
import type { BashOperations } from '@earendil-works/pi-coding-agent';

import { TimeoutError } from '../errors.ts';
import { MS_PER_SECOND } from '../process.ts';
import { quotePath } from '../quote.ts';
import type { Transport } from '../transport.ts';

/** The script a command runs: change directory first, then the command on its own lines. */
export function bashScript(remoteCwd: string, command: string): string {
  return `cd ${quotePath(remoteCwd)} || exit 1\n${command}`;
}

/**
 * Runs commands on the remote. `map` turns the cwd pi passes (a local path or a remote one) into a remote path.
 * `timeout` is in seconds, as the built-in tool passes it.
 */
export function createBashOps(transport: Transport, map: (path: string) => string): BashOperations {
  return {
    exec: async (command, cwd, { onData, signal, timeout }) => {
      try {
        const result = await transport.run(bashScript(map(cwd), command), {
          signal,
          timeoutMs: timeout === undefined ? undefined : timeout * MS_PER_SECOND,
          onData,
        });
        return { exitCode: result.code };
      } catch (error: unknown) {
        if (error instanceof TimeoutError) {
          throw new TypeError(`timeout:${String(timeout)}`, { cause: error });
        }
        throw error;
      }
    },
  };
}
