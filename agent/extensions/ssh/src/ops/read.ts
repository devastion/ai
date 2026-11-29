/* oxlint-disable typescript/prefer-readonly-parameter-types, unicorn/no-null -- OpsContext holds a Transport, a mutable class instance; ReadOperations.detectImageMimeType returns null for "not an image" */
import type { ReadOperations } from '@earendil-works/pi-coding-agent';

import { quotePath } from '../quote.ts';
import { firstLine } from './context.ts';
import type { OpsContext } from './context.ts';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

export function createReadOps(context: OpsContext): ReadOperations {
  const { transport, map, signal, timeoutMs, tools } = context;
  const options = { signal, timeoutMs };
  return {
    readFile: async (path) => {
      const remote = map(path);
      const result = await transport.run(`cat -- ${quotePath(remote)}`, options);
      if (result.code !== 0) {
        throw new Error(`Cannot read ${remote}: ${firstLine(result.stderr)}`);
      }
      return result.stdout;
    },
    access: async (path) => {
      const remote = map(path);
      const result = await transport.run(`test -r ${quotePath(remote)}`, options);
      if (result.code !== 0) {
        throw new Error(`Cannot read ${remote}: not readable or missing`);
      }
    },
    detectImageMimeType: async (path) => {
      if (!tools.has('file')) {
        return null;
      }
      const result = await transport.run(`file --mime-type -b -- ${quotePath(map(path))}`, options);
      const mime = result.stdout.toString('utf8').trim();
      return result.code === 0 && IMAGE_TYPES.has(mime) ? mime : null;
    },
    createReadStream: (path, streamOptions) =>
      transport.stream(`cat -- ${quotePath(map(path))}`, {
        signal: streamOptions.signal ?? signal,
      }),
  };
}
