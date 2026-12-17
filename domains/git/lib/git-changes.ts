import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';

import { isPathWithin } from '../../../apps/pi/lib/path.ts';

const exec = promisify(execFile);
const pathLimit = 100;
const scopes = ['Staged', 'Unstaged', 'Untracked'] as const;
const hiddenUnstaged =
  'Unstaged changes unavailable: Git clean/process filters are configured or could not be checked.';

type Scope = (typeof scopes)[number];

export function safeGitText(value: string) {
  return value.replaceAll(
    /[^\P{Cc}\n]|[\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export interface GitChange {
  scope: Scope;
  label: string;
  path: string | undefined;
}

async function git(cwd: string, args: Array<string>, signal: AbortSignal) {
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

function decode(bytes: Buffer) {
  const text = bytes.toString('utf8');
  return { text, valid: bytes.equals(Buffer.from(text)) };
}

async function unstagedAvailable(root: string, signal: AbortSignal) {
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

function diff(scope: 'Staged' | 'Unstaged') {
  return [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--no-relative',
    '--ignore-submodules=dirty',
    '--submodule=short',
    '--ita-invisible-in-index',
    ...(scope === 'Staged' ? ['--cached'] : []),
  ];
}

async function localRoot(cwd: string, signal: AbortSignal) {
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
    '/changes requires a local Git worktree containing Pi’s working directory.',
  );
}

async function list(root: string, scope: Scope, signal: AbortSignal) {
  const args =
    scope === 'Untracked'
      ? ['ls-files', '--others', '--exclude-standard', '-z', '--']
      : [...diff(scope), '--name-only', '-z', '--'];
  const { stdout, truncated } = await git(root, args, signal);
  const entries: Array<GitChange> = [];
  let start = 0;
  while (entries.length < pathLimit) {
    const end = stdout.indexOf(0, start);
    if (end < 0) {
      break;
    }
    const { text, valid } = decode(stdout.subarray(start, end));
    entries.push({ scope, label: text, path: valid ? text : undefined });
    start = end + 1;
  }
  return { entries, omitted: truncated || start < stdout.length };
}

export async function readLocalChanges(cwd: string, signal: AbortSignal) {
  const root = await localRoot(cwd, signal);
  const entries: Array<GitChange> = [];
  const notices: Array<string> = [];
  await Array.fromAsync(scopes, async (scope) => {
    signal.throwIfAborted();
    if (scope === 'Unstaged' && !(await unstagedAvailable(root, signal))) {
      notices.push(hiddenUnstaged);
      return;
    }
    try {
      const result = await list(root, scope, signal);
      entries.push(...result.entries);
      if (result.omitted) {
        notices.push(
          `${scope}: showing only the first ${result.entries.length} paths (list limit reached).`,
        );
      }
    } catch {
      notices.push(`${scope}: Git could not list paths.`);
    }
  });
  signal.throwIfAborted();
  return { root, entries, notices };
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

export async function changedLines(cwd: string, signal: AbortSignal) {
  const root = await localRoot(cwd, signal);
  if (!(await unstagedAvailable(root, signal))) {
    throw new Error(hiddenUnstaged);
  }
  const directory = relative(root, await realpath(cwd));
  const { stdout, truncated } = await git(
    root,
    [
      ...diff('Unstaged'),
      '--unified=0',
      '--inter-hunk-context=0',
      '--dst-prefix=b/',
      '--output-indicator-new=+',
      '--diff-filter=AM',
      'HEAD',
      '--',
      ...(directory ? [`:(top,literal)${directory}`] : []),
    ],
    signal,
  );
  const { text, valid } = decode(stdout);
  if (truncated || !valid) {
    throw new Error('Incomplete diff');
  }
  const lines = new Map<string, Set<number>>();
  let file: Set<number> | undefined;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = undefined;
    } else if (!file && line.startsWith('+++ b/')) {
      file = new Set();
      lines.set(join(root, line.slice(6).replace(/\t$/u, '')), file);
    } else if (line.startsWith('@@ ')) {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u.exec(line);
      if (!file || !hunk) {
        throw new Error('Unsupported diff path or hunk');
      }
      const start = Number(hunk[1]);
      const count = Number(hunk[2] ?? 1);
      for (let i = 0; i < count; i++) {
        file.add(start + i);
      }
    }
  }
  return lines;
}

export async function readLocalPatch(
  root: string,
  change: GitChange,
  signal: AbortSignal,
) {
  const { scope, path } = change;
  if (scope === 'Untracked') {
    return 'Untracked paths are listed only; their contents are not read.';
  }
  if (path === undefined) {
    return 'This path cannot be passed to Git without changing its bytes.';
  }
  if (scope === 'Unstaged' && !(await unstagedAvailable(root, signal))) {
    return hiddenUnstaged;
  }
  const { stdout, truncated } = await git(
    root,
    [
      ...diff(scope),
      '--',
      `:(top,literal)${path}`,
      `:(top,exclude,literal)${path}/`,
    ],
    signal,
  );
  const text = stdout.toString('utf8');
  return truncated
    ? `Diff truncated at the output limit.\n\n${text}`
    : text || 'No diff for this path now.';
}
