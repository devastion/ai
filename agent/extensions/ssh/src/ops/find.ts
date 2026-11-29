/* oxlint-disable typescript/prefer-readonly-parameter-types -- OpsContext holds a Transport, a mutable class instance */
import type { FindOperations } from '@earendil-works/pi-coding-agent';

import { quote, quotePath } from '../quote.ts';
import { firstLine } from './context.ts';
import type { OpsContext } from './context.ts';

/** Translates a glob to `find` tests; an approximation used only when `rg` is missing. */
function findTests(pattern: string): string {
  if (pattern.includes('/')) {
    const glob = pattern.replace(/^(?:\.\/)+/u, '').replaceAll('**', '*');
    return `-path ${quote(`./${glob}`)}`;
  }
  return `-name ${quote(pattern)}`;
}

/** The script that lists matching files below `cwd`, relative to it, at most `limit` of them. */
export function globScript(
  pattern: string,
  cwd: string,
  options: { ignore: readonly string[]; limit: number; hasRg: boolean },
): string {
  const limit = String(Math.max(1, Math.floor(options.limit)));
  const enter = `cd ${quotePath(cwd)} || exit 1`;
  if (options.hasRg) {
    const flag = pattern === pattern.toLowerCase() ? '--iglob' : '--glob';
    const ignores = options.ignore.map((glob) => `--glob ${quote(`!${glob}`)}`).join(' ');
    return `${enter}\nrg --files --hidden --color=never ${ignores} ${flag} ${quote(pattern)} | head -n ${limit}`;
  }
  return `${enter}\nfind . \\( -name node_modules -o -name .git \\) -prune -o -type f ${findTests(pattern)} -print | sed 's|^\\./||' | head -n ${limit}`;
}

export function createFindOps(context: OpsContext): FindOperations {
  const { transport, map, signal, timeoutMs, tools } = context;
  const base = { signal, timeoutMs };
  return {
    exists: async (path) => {
      const result = await transport.run(`test -e ${quotePath(map(path))}`, base);
      return result.code === 0;
    },
    glob: async (pattern, cwd, options) => {
      const script = globScript(pattern, map(cwd), { ...options, hasRg: tools.has('rg') });
      const result = await transport.run(script, base);
      // `rg` exits 1 when nothing matches; `head` hides that, so any other failure is real.
      if (result.code !== 0) {
        throw new Error(`find failed: ${firstLine(result.stderr)}`);
      }
      return result.stdout
        .toString('utf8')
        .split('\n')
        .filter((line) => line !== '');
    },
  };
}
