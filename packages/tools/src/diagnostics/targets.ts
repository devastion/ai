// The target files of a diagnostics call: the model's paths, else the files write/edit changed this session plus the
// files git reports as changed.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

function git(
  cwd: string,
  args: ReadonlyArray<string>,
): Promise<string | undefined> {
  return new Promise((done) => {
    execFile(
      'git',
      [...args],
      { cwd, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        done(error ? undefined : stdout);
      },
    );
  });
}

/** Changed, added and untracked files from `git status`, as absolute paths; none outside a repository. */
export async function gitChangedFiles(cwd: string): Promise<Array<string>> {
  const top = (await git(cwd, ['rev-parse', '--show-toplevel']))?.trim();
  const status = await git(cwd, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
  ]);
  if (!top || status === undefined) {
    return [];
  }
  const files: Array<string> = [];
  const entries = status.split('\0');
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i] ?? '';
    if (entry.length < 4) {
      continue;
    }
    const code = new Set(entry.slice(0, 2));
    // Renames and copies are followed by their source path.
    if (code.has('R') || code.has('C')) {
      i += 1;
    }
    if (!code.has('D')) {
      files.push(resolve(top, entry.slice(3)));
    }
  }
  return files;
}

export function normalizePath(path: string, cwd: string): string {
  return resolve(cwd, path.startsWith('@') ? path.slice(1) : path);
}

/** Whether `file` is one of `targets` or inside one of them (a target may be a directory). */
export function isTarget(
  file: string,
  targets: ReadonlyArray<string>,
): boolean {
  return targets.some(
    (target) => file === target || file.startsWith(`${target}/`),
  );
}

export async function targetFiles(
  cwd: string,
  paths: ReadonlyArray<string> | undefined,
  touched: ReadonlySet<string>,
): Promise<Array<string>> {
  if (paths && paths.length > 0) {
    return [...new Set(paths.map((p) => normalizePath(p, cwd)))].filter((p) =>
      existsSync(p),
    );
  }
  const all = new Set([...touched, ...(await gitChangedFiles(cwd))]);
  return [...all].filter((p) => existsSync(p)).sort();
}
