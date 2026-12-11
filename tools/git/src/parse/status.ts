export type ChangeKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type-changed'
  | 'unmerged';

export interface FileChange {
  path: string;
  kind: ChangeKind;
  origPath?: string;
}

export interface RepoStatus {
  head: string | undefined;
  branch: string | undefined;
  upstream: string | undefined;
  ahead: number;
  behind: number;
  staged: Array<FileChange>;
  unstaged: Array<FileChange>;
  untracked: Array<string>;
  conflicted: Array<string>;
}

const CODES = new Map<string, ChangeKind>([
  ['M', 'modified'],
  ['A', 'added'],
  ['D', 'deleted'],
  ['R', 'renamed'],
  ['C', 'copied'],
  ['T', 'type-changed'],
  ['U', 'unmerged'],
]);

function kindOf(code: string): ChangeKind {
  return CODES.get(code) ?? 'modified';
}

function afterSpaces(line: string, count: number): string {
  let index = 0;
  for (let found = 0; found < count; found++) {
    index = line.indexOf(' ', index) + 1;
  }
  return line.slice(index);
}

function emptyStatus(): RepoStatus {
  return {
    head: undefined,
    branch: undefined,
    upstream: undefined,
    ahead: 0,
    behind: 0,
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
  };
}

function headerLine(status: RepoStatus, line: string): void {
  const value = line.split(' ').slice(2).join(' ');
  if (line.startsWith('# branch.oid ')) {
    status.head = value === '(initial)' ? undefined : value;
  } else if (line.startsWith('# branch.head ')) {
    status.branch = value === '(detached)' ? undefined : value;
  } else if (line.startsWith('# branch.upstream ')) {
    status.upstream = value;
  } else if (line.startsWith('# branch.ab ')) {
    const [ahead = '+0', behind = '-0'] = line.split(' ').slice(2);
    status.ahead = Number(ahead.slice(1));
    status.behind = Number(behind.slice(1));
  }
}

function addChanges(
  status: RepoStatus,
  xy: string,
  path: string,
  origPath: string | undefined,
): void {
  const [x = '.', y = '.'] = xy;
  if (x !== '.') {
    status.staged.push({ path, kind: kindOf(x), origPath });
  }
  if (y !== '.') {
    status.unstaged.push({ path, kind: kindOf(y), origPath });
  }
}

export function parseStatus(output: string): RepoStatus {
  const status = emptyStatus();
  const entries = output.split('\0');
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? '';
    if (entry.startsWith('# ')) {
      headerLine(status, entry);
    } else if (entry.startsWith('1 ')) {
      addChanges(status, entry.slice(2, 4), afterSpaces(entry, 8), undefined);
    } else if (entry.startsWith('2 ')) {
      const origPath = entries[index + 1] ?? '';
      index++;
      addChanges(status, entry.slice(2, 4), afterSpaces(entry, 9), origPath);
    } else if (entry.startsWith('u ')) {
      status.conflicted.push(afterSpaces(entry, 10));
    } else if (entry.startsWith('? ')) {
      status.untracked.push(entry.slice(2));
    }
  }
  return status;
}
