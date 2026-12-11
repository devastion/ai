import { existsSync } from 'node:fs';
import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';

export type OperationName = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

const MARKERS: ReadonlyArray<readonly [string, OperationName]> = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
];

export async function operation(
  cwd: string,
  options: RunOptions = {},
): Promise<OperationName | undefined> {
  for (const [marker, name] of MARKERS) {
    const path = await runGit(
      cwd,
      ['rev-parse', '--path-format=absolute', '--git-path', marker],
      options,
    );
    if (path.ok && existsSync(path.stdout.trim())) {
      return name;
    }
  }
  return undefined;
}
