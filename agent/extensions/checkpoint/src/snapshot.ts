import { join } from 'node:path';

import type { CheckpointConfig } from './config.ts';
import { tryLstat } from './fs-safe.ts';
import type { SnapshotRecord } from './list.ts';
import { refName } from './shadow.ts';
import type { Shadow } from './shadow.ts';
import { encodeMeta, parseMeta } from './summary.ts';
import type { CommitMeta } from './summary.ts';

const NUL = '\0';
const KIB = 1024;
const MIB = KIB * KIB;
const STAT_BATCH = 256;
const LOG_FIELD = '\u001F';
const LOG_RECORD = '\u001E';

export type Capture =
  | { readonly kind: 'tree'; readonly tree: string; readonly skipped: readonly string[] }
  | { readonly kind: 'too-many'; readonly count: number };

type Classified = { keep: string[]; large: string[]; vanished: string[] };

async function classify(
  workTree: string,
  paths: readonly string[],
  maxBytes: number,
): Promise<Classified> {
  const result: Classified = { keep: [], large: [], vanished: [] };
  for (let start = 0; start < paths.length; start += STAT_BATCH) {
    const batch = paths.slice(start, start + STAT_BATCH);
    // oxlint-disable-next-line eslint/no-await-in-loop -- batches bound the number of open file handles
    const infos = await Promise.all(
      batch.map(async (path) => {
        const info = await tryLstat(join(workTree, path));
        return info;
      }),
    );
    for (const [index, info] of infos.entries()) {
      const path = batch[index] ?? '';
      if (info === undefined) {
        result.vanished.push(path);
      } else if (info.isFile() && info.size > maxBytes) {
        result.large.push(path);
      } else {
        result.keep.push(path);
      }
    }
  }
  return result;
}

function nulList(paths: readonly string[]): string {
  return paths.map((path) => `${path}${NUL}`).join('');
}

/**
 * Writes the project files into the session index and returns the tree. Files over the size limit
 * and files that vanished are dropped from the index, so a stale version is not kept.
 */
export async function captureTree(shadow: Shadow, config: CheckpointConfig): Promise<Capture> {
  await shadow.ensure(config.extraExcludes);
  const listing = await shadow.git([
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ]);
  // A trailing slash marks a nested repository, which a snapshot does not follow.
  const candidates = [...new Set(listing.split(NUL))].filter(
    (path) => path !== '' && !path.endsWith('/'),
  );
  if (candidates.length > config.maxFiles) {
    return { kind: 'too-many', count: candidates.length };
  }
  const { keep, large, vanished } = await classify(
    shadow.workTree,
    candidates,
    config.maxFileSizeMB * MIB,
  );
  const drop = [...large, ...vanished];
  if (drop.length > 0) {
    await shadow.git(
      [
        'rm',
        '--cached',
        '-f',
        '-q',
        '--ignore-unmatch',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      { input: nulList(drop) },
    );
  }
  if (keep.length > 0) {
    await shadow.git(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], {
      input: nulList(keep),
    });
  }
  const tree = await shadow.gitLine(['write-tree']);
  return { kind: 'tree', tree, skipped: large };
}

async function resolveCommit(shadow: Shadow, ref: string): Promise<string | undefined> {
  const result = await shadow.gitResult(['rev-parse', '--verify', '-q', `${ref}^{commit}`], {
    allowFailure: true,
  });
  const commit = result.stdout.trim();
  return result.code === 0 && commit !== '' ? commit : undefined;
}

export async function treeOf(shadow: Shadow, commit: string): Promise<string> {
  const tree = await shadow.gitLine(['rev-parse', `${commit}^{tree}`]);
  return tree;
}

/** Writes a commit for `tree` on top of `parent` and moves the session ref to it. */
export async function commitTree(
  shadow: Shadow,
  tree: string,
  meta: CommitMeta,
  parent?: string,
): Promise<string> {
  const args = ['commit-tree', tree, ...(parent === undefined ? [] : ['-p', parent])];
  const commit = await shadow.gitLine([...args, '-m', encodeMeta(meta)]);
  await shadow.git(['update-ref', shadow.ref, commit]);
  return commit;
}

/** The session's newest commit; a fork's first snapshot continues from its parent session's. */
export async function headCommit(
  shadow: Shadow,
  parentSessionId?: string,
): Promise<string | undefined> {
  const own = await resolveCommit(shadow, shadow.ref);
  if (own !== undefined || parentSessionId === undefined) {
    return own;
  }
  return resolveCommit(shadow, refName(parentSessionId));
}

async function countFiles(shadow: Shadow, tree: string, previous?: string): Promise<number> {
  const output =
    previous === undefined
      ? await shadow.git(['ls-tree', '-r', '--name-only', '-z', tree])
      : await shadow.git(['diff-tree', '-r', '--name-only', '-z', previous, tree]);
  return output.split(NUL).filter((path) => path !== '').length;
}

export type SnapshotOutcome =
  | {
      readonly kind: 'created';
      readonly commit: string;
      readonly tree: string;
      readonly filesChanged: number;
      readonly skipped: readonly string[];
    }
  | { readonly kind: 'reused'; readonly commit: string; readonly tree: string }
  | { readonly kind: 'too-many'; readonly count: number };

export type SnapshotRequest = {
  readonly meta: CommitMeta;
  readonly parentSessionId?: string;
};

/** Captures the files and commits them unless the tree equals the previous snapshot's. */
export async function takeSnapshot(
  shadow: Shadow,
  config: CheckpointConfig,
  request: SnapshotRequest,
): Promise<SnapshotOutcome> {
  const capture = await captureTree(shadow, config);
  if (capture.kind === 'too-many') {
    return capture;
  }
  const previous = await headCommit(shadow, request.parentSessionId);
  const previousTree = previous === undefined ? undefined : await treeOf(shadow, previous);
  if (previous !== undefined && previousTree === capture.tree) {
    await shadow.git(['update-ref', shadow.ref, previous]);
    return { kind: 'reused', commit: previous, tree: capture.tree };
  }
  const filesChanged = await countFiles(shadow, capture.tree, previousTree);
  const commit = await commitTree(shadow, capture.tree, request.meta, previous);
  return { kind: 'created', commit, tree: capture.tree, filesChanged, skipped: capture.skipped };
}

/** The commits of `ref` (default: the session's), oldest first. */
export async function readChain(
  shadow: Shadow,
  ref: string = shadow.ref,
): Promise<SnapshotRecord[]> {
  const result = await shadow.gitResult(
    [
      'log',
      '--first-parent',
      '--reverse',
      `--format=%H${LOG_FIELD}%T${LOG_FIELD}%ct${LOG_FIELD}%s${LOG_RECORD}`,
      ref,
      '--',
    ],
    { allowFailure: true },
  );
  if (result.code !== 0) {
    return [];
  }
  return result.stdout
    .split(LOG_RECORD)
    .map((record) => record.trim())
    .filter((record) => record !== '')
    .map((record): SnapshotRecord => {
      const [commit = '', tree = '', time = '0', ...message] = record.split(LOG_FIELD);
      return { commit, tree, time: Number(time), message: message.join(LOG_FIELD) };
    });
}

/** This session's auto and manual snapshots: the number in the status. */
export async function countOwn(shadow: Shadow): Promise<number> {
  const chain = await readChain(shadow);
  return chain.filter((record) => {
    const meta = parseMeta(record.message);
    return meta?.session === shadow.sessionId && meta.reason !== 'pre-restore';
  }).length;
}
