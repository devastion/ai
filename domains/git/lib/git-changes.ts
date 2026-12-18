import { realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';

import {
  git,
  decode,
  unstagedAvailable,
  localRoot,
} from '@devastion/shared/git-workspace';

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
