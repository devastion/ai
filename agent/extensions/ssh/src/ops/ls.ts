/* oxlint-disable typescript/prefer-readonly-parameter-types -- OpsContext holds a Transport, a mutable class instance */
import { posix } from 'node:path';

import type { LsOperations } from '@earendil-works/pi-coding-agent';

import { quotePath } from '../quote.ts';
import { firstLine } from './context.ts';
import type { OpsContext } from './context.ts';

/** Parses `ls -1ApL` output: a trailing `/` marks a directory. */
export function parseListing(output: string): Array<{ name: string; directory: boolean }> {
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line) =>
      line.endsWith('/')
        ? { name: line.slice(0, -1), directory: true }
        : { name: line, directory: false },
    );
}

export function createLsOps(context: OpsContext): LsOperations {
  const { transport, map, signal, timeoutMs } = context;
  const options = { signal, timeoutMs };
  // One `ls` per directory fills this, so the built-in's per-entry stat needs no extra round trips.
  const kinds = new Map<string, boolean>();
  return {
    exists: async (path) => {
      const result = await transport.run(`test -e ${quotePath(map(path))}`, options);
      return result.code === 0;
    },
    stat: async (path) => {
      const known = kinds.get(path);
      if (known !== undefined) {
        return { isDirectory: () => known };
      }
      const quoted = quotePath(map(path));
      const result = await transport.run(
        `if test -d ${quoted}; then echo d; elif test -e ${quoted}; then echo f; else exit 1; fi`,
        options,
      );
      if (result.code !== 0) {
        throw new Error(`Cannot stat ${path}`);
      }
      const directory = result.stdout.toString('utf8').trim() === 'd';
      return { isDirectory: () => directory };
    },
    readdir: async (path) => {
      const result = await transport.run(`LC_ALL=C ls -1ApL -- ${quotePath(map(path))}`, options);
      if (result.code !== 0) {
        throw new Error(firstLine(result.stderr));
      }
      const entries = parseListing(result.stdout.toString('utf8'));
      for (const entry of entries) {
        kinds.set(posix.join(path, entry.name), entry.directory);
      }
      return entries.map((entry) => entry.name);
    },
  };
}
