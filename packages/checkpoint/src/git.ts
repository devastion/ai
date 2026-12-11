import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, rm, rmdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const MAX_BUFFER = 256 * 1024 * 1024;
const IDENTITY = {
  GIT_AUTHOR_NAME: 'checkpoint',
  GIT_AUTHOR_EMAIL: 'checkpoint@localhost',
  GIT_COMMITTER_NAME: 'checkpoint',
  GIT_COMMITTER_EMAIL: 'checkpoint@localhost',
};

function git(
  root: string,
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      'git',
      ['-C', root, ...args],
      {
        env: { ...process.env, ...IDENTITY, ...env },
        maxBuffer: MAX_BUFFER,
      },
      (error, stdout) => {
        if (error) {
          reject(error);
        } else {
          resolvePromise(stdout);
        }
      },
    );
  });
}

async function gitDirPath(root: string, name: string): Promise<string> {
  return resolve(
    root,
    (await git(root, ['rev-parse', '--git-path', name])).trim(),
  );
}

async function withTempIndex<T>(
  root: string,
  run: (env: Record<string, string>) => Promise<T>,
): Promise<T> {
  const realIndex = await gitDirPath(root, 'index');
  const tempIndex = join(
    dirname(realIndex),
    `checkpoint-${randomUUID()}.index`,
  );
  if (existsSync(realIndex)) {
    await copyFile(realIndex, tempIndex);
  }
  try {
    return await run({ GIT_INDEX_FILE: tempIndex });
  } finally {
    await rm(tempIndex, { force: true });
  }
}

async function headOf(root: string): Promise<string | undefined> {
  return git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(
    (sha) => sha.trim(),
    () => undefined,
  );
}

export async function workTree(cwd: string): Promise<string | undefined> {
  return git(cwd, ['rev-parse', '--show-toplevel']).then(
    (top) => top.trim(),
    () => undefined,
  );
}

export async function currentTree(root: string): Promise<string> {
  return withTempIndex(root, async (env) => {
    await git(root, ['add', '-A', ':/'], env);
    return (await git(root, ['write-tree'], env)).trim();
  });
}

export async function treeOf(root: string, commit: string): Promise<string> {
  return (await git(root, ['rev-parse', `${commit}^{tree}`])).trim();
}

export async function snapshot(
  root: string,
  refPrefix: string,
  previous?: string,
): Promise<string> {
  const tree = await currentTree(root);
  if (previous !== undefined && (await treeOf(root, previous)) === tree) {
    return previous;
  }
  const head = await headOf(root);
  const parents = head === undefined ? [] : ['-p', head];
  const commit = (
    await git(root, [
      'commit-tree',
      tree,
      ...parents,
      '--no-gpg-sign',
      '-m',
      'checkpoint',
    ])
  ).trim();
  await git(root, ['update-ref', `${refPrefix}/${commit}`, commit]);
  return commit;
}

async function removeFile(root: string, path: string): Promise<void> {
  const file = join(root, path);
  await rm(file, { force: true });
  for (let dir = dirname(file); dir !== root; dir = dirname(dir)) {
    const removed = await rmdir(dir).then(
      () => true,
      () => false,
    );
    if (!removed) {
      return;
    }
  }
}

export async function restore(
  root: string,
  commit: string,
  refPrefix: string,
): Promise<string> {
  const undo = await snapshot(root, refPrefix);
  const added = (
    await git(root, [
      'diff',
      '-z',
      '--name-only',
      '--diff-filter=A',
      commit,
      undo,
    ])
  )
    .split('\0')
    .filter((path) => path.length > 0);
  for (const path of added) {
    await removeFile(root, path);
  }
  await withTempIndex(root, async (env) => {
    await git(root, ['read-tree', commit], env);
    await git(root, ['checkout-index', '-a', '-f'], env);
  });
  return undo;
}

export async function prune(
  root: string,
  refPrefix: string,
  olderThanDays: number,
  now: number,
): Promise<number> {
  const cutoff = Math.floor(now / 1000) - olderThanDays * 24 * 60 * 60;
  const refs = (
    await git(root, [
      'for-each-ref',
      '--format=%(refname) %(committerdate:unix)',
      refPrefix,
    ])
  )
    .split('\n')
    .filter((line) => line.length > 0);
  let deleted = 0;
  for (const line of refs) {
    const [ref, committed] = line.split(' ');
    if (ref !== undefined && Number(committed) < cutoff) {
      await git(root, ['update-ref', '-d', ref]);
      deleted += 1;
    }
  }
  return deleted;
}

export async function differingFiles(
  root: string,
  before: string,
  after: string,
): Promise<Array<string>> {
  return (await git(root, ['diff', '-z', '--name-only', before, after]))
    .split('\0')
    .filter((path) => path.length > 0);
}
