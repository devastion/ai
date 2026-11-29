import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, isMissingFile } from '@devastion/pi-lib/config';

export const STATE_ENTRY = 'preset:state';

export type EntryLike = {
  readonly type: string;
  readonly customType?: string;
  readonly data?: unknown;
};
export type StartupSource = 'flag' | 'branch' | 'file';

export function statePath(): string {
  return agentConfigPath('preset-state.json');
}

function nameOf(data: unknown): string | undefined {
  return isRecord(data) && typeof data['name'] === 'string' && data['name'] !== ''
    ? data['name']
    : undefined;
}

function stateEntries(branch: readonly EntryLike[]): string[] {
  const names: string[] = [];
  for (const entry of branch) {
    const name =
      entry.type === 'custom' && entry.customType === STATE_ENTRY ? nameOf(entry.data) : undefined;
    if (name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

/** The preset that was active last on this branch. */
export function latestBranchPreset(branch: readonly EntryLike[]): string | undefined {
  return stateEntries(branch).at(-1);
}

/** Presets already applied on this branch, which therefore need no second confirmation. */
export function confirmedOnBranch(branch: readonly EntryLike[]): ReadonlySet<string> {
  return new Set(stateEntries(branch));
}

export async function readStateFile(path: string = statePath()): Promise<string | undefined> {
  try {
    return nameOf(JSON.parse(await readFile(path, 'utf8')));
  } catch (error: unknown) {
    if (isMissingFile(error) || error instanceof SyntaxError) {
      return undefined;
    }
    throw error;
  }
}

export async function writeStateFile(name: string, path: string = statePath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify({ name })}\n`);
  await rename(temp, path);
}

/** Flag, then the branch (resumed session), then the state file. */
export async function resolveStartup(input: {
  readonly flag: unknown;
  readonly branch: readonly EntryLike[];
  readonly readFile?: () => Promise<string | undefined>;
}): Promise<{ readonly name: string; readonly source: StartupSource } | undefined> {
  if (typeof input.flag === 'string' && input.flag !== '') {
    return { name: input.flag, source: 'flag' };
  }
  const fromBranch = latestBranchPreset(input.branch);
  if (fromBranch !== undefined) {
    return { name: fromBranch, source: 'branch' };
  }
  const fromFile = await (input.readFile ?? readStateFile)();
  return fromFile === undefined ? undefined : { name: fromFile, source: 'file' };
}
