import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { CheckpointConfig } from './config.ts';
import { gcDue, planRewrite, staleSessions } from './retention.ts';
import type { SessionRef } from './retention.ts';
import type { Shadow } from './shadow.ts';
import { readChain } from './snapshot.ts';

const GC_TIMEOUT_FACTOR = 6;
const FIELD = '\0';
const REF_PREFIX = 'refs/pi/';
const MS = 1000;

/** Trims the session's chain to the newest `keep` commits. Hashes change; trees do not. */
export async function trimChain(shadow: Shadow, keep: number): Promise<boolean> {
  const plan = planRewrite(await readChain(shadow), keep);
  if (plan === undefined) {
    return false;
  }
  let parent: string | undefined;
  for (const step of plan) {
    const args = ['commit-tree', step.tree, ...(parent === undefined ? [] : ['-p', parent])];
    const when = `${String(step.time)} +0000`;
    // oxlint-disable-next-line eslint/no-await-in-loop -- each commit needs its parent's hash
    parent = await shadow.gitLine([...args, '-m', step.message], {
      env: { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when },
    });
  }
  if (parent !== undefined) {
    await shadow.git(['update-ref', shadow.ref, parent]);
  }
  return true;
}

async function listSessionRefs(shadow: Shadow): Promise<SessionRef[]> {
  const output = await shadow.git([
    'for-each-ref',
    '--format=%(refname)%00%(committerdate:unix)',
    REF_PREFIX,
  ]);
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line): SessionRef => {
      const [name = '', time = '0'] = line.split(FIELD);
      return { sessionId: name.slice(REF_PREFIX.length), time: Number(time) };
    });
}

/** Deletes refs and index files of sessions idle longer than `maxAgeDays`. Returns their ids. */
export async function deleteStaleSessions(
  shadow: Shadow,
  config: CheckpointConfig,
  nowSeconds: number,
): Promise<string[]> {
  const stale = staleSessions(
    await listSessionRefs(shadow),
    nowSeconds,
    config.maxAgeDays,
    shadow.sessionId,
  );
  for (const id of stale) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- few refs; one git process at a time
    await shadow.git(['update-ref', '-d', `${REF_PREFIX}${id}`]);
    // oxlint-disable-next-line eslint/no-await-in-loop -- as above
    await rm(shadow.indexPath(id), { force: true });
  }
  return stale;
}

export const GC_MARKER = 'pi-last-gc';

/** Runs `git gc` with the default prune age, at most once a day. */
export async function gcIfDue(
  shadow: Shadow,
  config: CheckpointConfig,
  nowSeconds: number,
): Promise<boolean> {
  const marker = join(shadow.dir, GC_MARKER);
  const text = await readFile(marker, 'utf8').catch(() => '');
  const last = text.trim() === '' ? undefined : Number(text.trim());
  if (!gcDue(last, nowSeconds)) {
    return false;
  }
  await shadow.git(['gc', '--quiet'], { timeoutMs: config.gitTimeoutMs * GC_TIMEOUT_FACTOR });
  await writeFile(marker, `${String(nowSeconds)}\n`);
  return true;
}

export function currentSeconds(): number {
  return Math.floor(Date.now() / MS);
}
