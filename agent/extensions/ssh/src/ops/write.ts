import { randomBytes } from 'node:crypto';
/* oxlint-disable typescript/prefer-readonly-parameter-types -- OpsContext holds a Transport, a mutable class instance */
import { posix } from 'node:path';

import type { EditOperations, WriteOperations } from '@earendil-works/pi-coding-agent';

import { quotePath } from '../quote.ts';
import { firstLine } from './context.ts';
import type { OpsContext } from './context.ts';
import { createReadOps } from './read.ts';

const SUFFIX_BYTES = 6;

/** The script a write runs; the content comes through stdin, never through argv. */
export function writeScript(remote: string, suffix: string): string {
  const tmp = quotePath(
    posix.join(posix.dirname(remote), `.${posix.basename(remote)}.pi-${suffix}`),
  );
  const target = quotePath(remote);
  return `cat > ${tmp} && mv -- ${tmp} ${target} || { rm -f -- ${tmp}; exit 1; }`;
}

export function createWriteOps(context: OpsContext): WriteOperations {
  const { transport, map, signal, timeoutMs } = context;
  const options = { signal, timeoutMs };
  return {
    writeFile: async (path, content) => {
      const remote = map(path);
      const result = await transport.run(
        writeScript(remote, randomBytes(SUFFIX_BYTES).toString('hex')),
        {
          ...options,
          stdin: Buffer.from(content, 'utf8'),
        },
      );
      if (result.code !== 0) {
        throw new Error(`Cannot write ${remote}: ${firstLine(result.stderr)}`);
      }
    },
    mkdir: async (dir) => {
      const remote = map(dir);
      const result = await transport.run(`mkdir -p -- ${quotePath(remote)}`, options);
      if (result.code !== 0) {
        throw new Error(`Cannot create ${remote}: ${firstLine(result.stderr)}`);
      }
    },
  };
}

export function createEditOps(context: OpsContext): EditOperations {
  const read = createReadOps(context);
  const write = createWriteOps(context);
  const { transport, map, signal, timeoutMs } = context;
  return {
    readFile: read.readFile,
    writeFile: write.writeFile,
    access: async (path) => {
      const remote = map(path);
      const quoted = quotePath(remote);
      const result = await transport.run(`test -r ${quoted} && test -w ${quoted}`, {
        signal,
        timeoutMs,
      });
      if (result.code !== 0) {
        throw new Error(`Cannot edit ${remote}: not readable and writable, or missing`);
      }
    },
  };
}
