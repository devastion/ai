import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';

import { isPathWithin } from './path.ts';

const exec = promisify(execFile);
export async function git(
  cwd: string,
  args: Array<string>,
  signal: AbortSignal,
) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  );
  Object.assign(env, {
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
  });
  try {
    const { stdout } = await exec(
      'git',
      [
        '--no-pager',
        '-c',
        'core.fsmonitor=false',
        ...(args[0] === 'rev-parse' ? [] : [`--work-tree=${cwd}`]),
        ...args,
      ],
      {
        cwd,
        env,
        signal,
        encoding: 'buffer',
        timeout: 5000,
        maxBuffer: 256 * 1024,
      },
    );
    return { stdout, truncated: false };
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      if (
        args[0] === 'config' &&
        error.code === 1 &&
        'stderr' in error &&
        Buffer.isBuffer(error.stderr) &&
        error.stderr.length === 0
      ) {
        return { stdout: Buffer.alloc(0), truncated: false };
      }
      if (
        error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' &&
        'stdout' in error &&
        Buffer.isBuffer(error.stdout)
      ) {
        return { stdout: error.stdout, truncated: true };
      }
    }
    throw error;
  }
}

export function decode(bytes: Buffer) {
  const text = bytes.toString('utf8');
  return { text, valid: bytes.equals(Buffer.from(text)) };
}

export async function unstagedAvailable(root: string, signal: AbortSignal) {
  try {
    const { stdout, truncated } = await git(
      root,
      [
        'config',
        '--includes',
        '--get-regexp',
        String.raw`^filter\..*\.(clean|process)$`,
      ],
      signal,
    );
    return !truncated && stdout.length === 0;
  } catch {
    return false;
  }
}

export async function localRoot(cwd: string, signal: AbortSignal) {
  try {
    const directory = await realpath(cwd);
    const { stdout, truncated } = await git(
      directory,
      ['rev-parse', '--show-toplevel'],
      signal,
    );
    const { text, valid } = decode(stdout.subarray(0, -1));
    if (!truncated && valid && stdout.at(-1) === 10 && isAbsolute(text)) {
      const root = await realpath(text);
      if (isPathWithin(root, directory)) {
        return root;
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  throw new Error(
    'This operation requires a local Git worktree containing Pi’s working directory.',
  );
}

export async function cleanTargets(
  cwd: string,
  paths: Set<string>,
  signal: AbortSignal,
) {
  try {
    const root = await localRoot(cwd, signal);
    if (!(await unstagedAvailable(root, signal))) {
      return false;
    }
    const names = [...paths].map((path) => relative(root, path));
    const tracked = await git(
      root,
      ['--literal-pathspecs', 'ls-files', '-v', '-z', '--', ...names],
      signal,
    );
    const listed = new Set(tracked.stdout.toString('utf8').split('\0'));
    if (tracked.truncated || names.some((name) => !listed.has(`H ${name}`))) {
      return false;
    }
    const { stdout, truncated } = await git(
      root,
      [
        '--literal-pathspecs',
        'status',
        '--porcelain=v1',
        '-z',
        '--no-renames',
        '--ignored',
        '--untracked-files=all',
        '--ignore-submodules=all',
        '--',
        ...names,
      ],
      signal,
    );
    return !truncated && stdout.length === 0;
  } catch {
    return false;
  }
}

export async function workspaceFingerprint(cwd: string, signal: AbortSignal) {
  try {
    const root = await localRoot(cwd, signal);
    const hash = createHash('sha256').update(root);
    async function read(args: Array<string>) {
      const { stdout, truncated } = await git(root, args, signal);
      if (truncated) {
        throw new Error('Incomplete Git snapshot.');
      }
      hash.update(stdout).update('\0');
      return stdout;
    }
    try {
      await read(['rev-parse', '--verify', '--quiet', 'HEAD']);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 1)) {
        return;
      }
      await read(['symbolic-ref', 'HEAD']);
    }
    const index = await read(['ls-files', '--stage', '-z']);
    if (/(?:^|\0)160000 /u.test(index.toString())) {
      return;
    }
    const paths = decode(
      await read([
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '-z',
      ]),
    );
    if (!paths.valid) {
      return;
    }
    const names = paths.text.split('\0').filter(Boolean);
    if (names.length > 5000) {
      return;
    }
    for (let i = 0; i < names.length; i += 32) {
      signal.throwIfAborted();
      const entries = await Promise.all(
        names.slice(i, i + 32).map(async (name) => {
          try {
            const info = await lstat(join(root, name), { bigint: true });
            return `${info.dev}:${info.ino}:${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
          } catch (error) {
            if (
              error instanceof Error &&
              'code' in error &&
              error.code === 'ENOENT'
            ) {
              return 'deleted';
            }
            throw error;
          }
        }),
      );
      hash.update(entries.join('\0')).update('\0');
    }
    return hash.digest('hex');
  } catch {
    return;
  }
}

export async function readLocalHistory(
  cwd: string,
  path: string,
  signal: AbortSignal,
) {
  if (
    isAbsolute(path) ||
    path
      .split(/[\\/]/u)
      .some((part) => !part || part === '.' || part === '..') ||
    /\p{Cc}/u.test(path)
  ) {
    throw new Error('Expected a repository-relative file path.');
  }
  const root = await localRoot(cwd, signal);
  return git(
    root,
    [
      '--literal-pathspecs',
      'log',
      '-n',
      '20',
      '--no-color',
      '--no-show-signature',
      '--no-ext-diff',
      '--no-textconv',
      '--format=%H %P %aI %s',
      '--follow',
      '-p',
      'HEAD',
      '--',
      path,
    ],
    signal,
  );
}
