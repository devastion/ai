import { copyFile, lstat, mkdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, matchesGlob, normalize, relative, sep } from 'node:path';

import { CREDENTIAL_GLOBS, DOTENV_EXCEPT, DOTENV_GLOBS, KEY_GLOBS } from '@devastion/pi-lib';
import { describeError } from '@devastion/pi-lib/config';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Exec } from './git.ts';

const SETUP_TIMEOUT_MS = 600_000;
const HOME_PREFIX = '~/';

/** Home-relative credential globs (`~/.ssh`) also apply to the same names inside a project. */
const CREDENTIAL_PROJECT_GLOBS = CREDENTIAL_GLOBS.flatMap((glob) =>
  glob.startsWith(HOME_PREFIX)
    ? [glob.slice(HOME_PREFIX.length), `**/${glob.slice(HOME_PREFIX.length)}`]
    : [glob],
);
const SECRET_GLOBS = [...DOTENV_GLOBS, ...KEY_GLOBS, ...CREDENTIAL_PROJECT_GLOBS];

function matchesAny(path: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchesGlob(path, glob.toLowerCase()));
}

/**
 * True for paths that hold secrets: `.env*` (not the examples), key files and credential files
 * (worktree spec §5). Matching ignores case, so `.ENV` is caught on case-insensitive disks.
 */
export function isSecretPath(path: string): boolean {
  const clean = normalize(path).toLowerCase();
  if (matchesAny(clean, DOTENV_EXCEPT)) {
    return false;
  }
  return matchesAny(clean, SECRET_GLOBS);
}

/** Why a `copy` entry is refused, or `undefined` when it may be copied. */
export function copyRefusal(path: string): string | undefined {
  if (isAbsolute(path) || normalize(path).split(/[/\\]/u).includes('..')) {
    return `"${path}" must be a relative path inside the repository`;
  }
  return isSecretPath(path) ? `"${path}" matches a secret glob and is never copied` : undefined;
}

export type CopyReport = { readonly copied: string[]; readonly skipped: string[] };

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function lstatOrUndefined(
  path: string,
): Promise<Awaited<ReturnType<typeof lstat>> | undefined> {
  try {
    return await lstat(path);
  } catch {
    return undefined;
  }
}

/** Refuses a symlink anywhere on `file` below `root` (the file itself or a parent directory). */
async function refuseSymlinks(root: string, file: string, role: string): Promise<void> {
  let current = root;
  for (const part of normalize(file).split(sep)) {
    current = join(current, part);
    // oxlint-disable-next-line eslint/no-await-in-loop -- each level depends on the previous one
    const info = await lstatOrUndefined(current);
    if (info === undefined) {
      return;
    }
    if (info.isSymbolicLink()) {
      throw new Error(`worktree: copy ${role} "${file}" goes through a symlink and is refused`);
    }
  }
}

/** The real source path when `file` may be copied, `undefined` when it is missing or not a file. */
async function inspect(from: string, to: string, file: string): Promise<string | undefined> {
  await refuseSymlinks(from, file, 'source');
  await refuseSymlinks(to, file, 'target');
  const info = await lstatOrUndefined(join(from, file));
  if (info?.isFile() !== true) {
    return undefined;
  }
  const [realFrom, realSource] = await Promise.all([realpath(from), realpath(join(from, file))]);
  // The target has no symlink below `to` (checked above), so it stays inside the worktree.
  if (!isInside(realFrom, realSource)) {
    throw new Error(`worktree: copy "${file}" resolves outside the repository and is refused`);
  }
  const resolved = relative(realFrom, realSource);
  if (isSecretPath(resolved)) {
    throw new Error(`worktree: copy "${file}" resolves to a secret file and is refused`);
  }
  return realSource;
}

/**
 * Copies `files` from `from` to `to`. Every file is checked first, so a refused one throws before
 * anything is copied: secret globs (case-insensitive, on the resolved path), symlinks on source
 * or target, and paths that resolve outside either directory.
 */
export async function copyFiles(
  from: string,
  to: string,
  files: readonly string[],
): Promise<CopyReport> {
  for (const file of files) {
    const refusal = copyRefusal(file);
    if (refusal !== undefined) {
      throw new Error(`worktree: ${refusal}`);
    }
  }
  const report: CopyReport = { copied: [], skipped: [] };
  const plan: Array<{ file: string; source: string }> = [];
  for (const file of files) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- files are checked one at a time
    const source = await inspect(from, to, file);
    if (source === undefined) {
      report.skipped.push(file);
    } else {
      plan.push({ file, source });
    }
  }
  for (const { file, source } of plan) {
    const target = join(to, file);
    // oxlint-disable-next-line eslint/no-await-in-loop -- files are copied one at a time
    await mkdir(dirname(target), { recursive: true });
    // oxlint-disable-next-line eslint/no-await-in-loop -- files are copied one at a time
    await copyFile(source, target);
    report.copied.push(file);
  }
  return report;
}

export type CommandLine = readonly string[];

export type SetupOptions = {
  readonly exec: Exec;
  readonly ctx: ExtensionContext;
  readonly name: string;
  readonly dir: string;
  readonly commands: readonly CommandLine[];
};

/** `true` when the rest of the setup may run; `false` stops it. */
async function runOne(options: SetupOptions, command: CommandLine): Promise<boolean> {
  const { exec, ctx, name, dir } = options;
  const [program, ...args] = command;
  if (program === undefined) {
    return true;
  }
  const line = command.join(' ');
  const approved = await ctx.ui.confirm(`Run setup in ${name}: ${line}?`, `Directory: ${dir}`);
  if (!approved) {
    ctx.ui.notify(`Setup skipped: ${line}`, 'info');
    return true;
  }
  const result = await exec(program, args, { cwd: dir, timeout: SETUP_TIMEOUT_MS }).catch(
    (error: unknown) => ({ code: 1, killed: false, stderr: describeError(error) }),
  );
  if (result.code === 0) {
    return true;
  }
  const reason = result.killed ? 'timed out' : `failed with exit code ${result.code}`;
  ctx.ui.notify(`Setup command "${line}" ${reason}; later setup commands skipped.`, 'warning');
  return false;
}

/**
 * Runs the setup commands in the new worktree, each after a confirmation (worktree spec §5). A
 * declined command is skipped; a failing one stops the rest. Without a UI nothing runs.
 */
export async function runSetup(options: SetupOptions): Promise<void> {
  const { ctx, name, commands } = options;
  if (commands.length > 0 && !ctx.hasUI) {
    ctx.ui.notify(`Setup skipped in ${name}: no UI to confirm it.`, 'warning');
    return;
  }
  for (const command of commands) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each command needs its own answer, in order
    if (!(await runOne(options, command))) {
      return;
    }
  }
}
