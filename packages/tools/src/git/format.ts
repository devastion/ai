import type { ConflictReport } from '@devastion/git';
import type {
  BlameLine,
  Branch,
  ChangeKind,
  Commit,
  FileChange,
  FileStat,
  RepoStatus,
} from '@devastion/git';

export interface Caps {
  maxOutputBytes: number;
  maxLines: number;
}

const LETTERS: Readonly<Record<ChangeKind, string>> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  'type-changed': 'T',
  unmerged: 'U',
};

export function cap(text: string, caps: Caps, hint: string): string {
  const lines = text.split('\n');
  let kept = lines.slice(0, caps.maxLines).join('\n');
  if (Buffer.byteLength(kept) > caps.maxOutputBytes) {
    kept = Buffer.from(kept).subarray(0, caps.maxOutputBytes).toString('utf8');
  }
  const cut = kept.length < text.length;
  if (!cut) {
    return text;
  }
  const omitted = lines.length - kept.split('\n').length;
  return `${kept.replace(/\n$/, '')}\n… output cut (${omitted > 0 ? `${omitted} more line(s)` : 'long lines'}); ${hint}`;
}

function changeLine(change: FileChange): string {
  const origin =
    change.origPath === undefined ? '' : ` (from ${change.origPath})`;
  return `  ${LETTERS[change.kind]} ${change.path}${origin}`;
}

function section(
  title: string,
  changes: ReadonlyArray<FileChange>,
): Array<string> {
  return changes.length === 0
    ? []
    : [`${title} (${changes.length}):`, ...changes.map(changeLine)];
}

export function statusText(
  value: RepoStatus,
  task: string | undefined,
  during: string | undefined,
): string {
  const head =
    value.branch === undefined
      ? `detached at ${value.head?.slice(0, 12) ?? '(no commit)'}`
      : `branch ${value.branch}`;
  const upstream =
    value.upstream === undefined
      ? ''
      : ` (upstream ${value.upstream}, ahead ${value.ahead}, behind ${value.behind})`;
  const clean =
    value.staged.length +
      value.unstaged.length +
      value.untracked.length +
      value.conflicted.length ===
    0;
  return [
    `${head}${upstream}`,
    ...(during === undefined ? [] : [`${during} in progress`]),
    ...(task === undefined ? [] : [task]),
    ...section(
      'conflicted',
      value.conflicted.map((path) => ({ path, kind: 'unmerged' as const })),
    ),
    ...section('staged', value.staged),
    ...section('unstaged', value.unstaged),
    ...(value.untracked.length === 0
      ? []
      : [
          `untracked (${value.untracked.length}):`,
          ...value.untracked.map((p) => `  ? ${p}`),
        ]),
    ...(clean ? ['working tree clean'] : []),
  ].join('\n');
}

export function commitLine(commit: Commit): string {
  return `${commit.short} ${commit.subject} (${commit.author}, ${commit.date.slice(0, 10)})`;
}

export function statsText(files: ReadonlyArray<FileStat>): string {
  return files
    .map((f) => `  +${f.added ?? '-'} -${f.deleted ?? '-'} ${f.path}`)
    .join('\n');
}

export function branchText(branch: Branch): string {
  const mark = branch.current ? '*' : ' ';
  const track = branch.track === '' ? '' : ` [${branch.track}]`;
  const where =
    branch.worktree === undefined ? '' : ` worktree ${branch.worktree}`;
  const upstream =
    branch.upstream === undefined ? '' : ` -> ${branch.upstream}`;
  return `${mark} ${branch.name} ${branch.short}${upstream}${track}${where}`;
}

export function blameText(lines: ReadonlyArray<BlameLine>): string {
  return lines
    .map(
      (l) =>
        `${l.hash.slice(0, 8)} ${l.line.toString().padStart(4)} ${l.author}: ${l.content}`,
    )
    .join('\n');
}

export function conflictText(report: ConflictReport): string {
  if (report.files.length === 0) {
    return 'no conflicted files';
  }
  const lines = [
    `${report.operation ?? 'operation'} stopped on ${report.files.length} file(s); ${report.ours} is ours, ${report.theirs} is theirs${report.base === undefined ? '' : `, base ${report.base.slice(0, 12)}`}:`,
  ];
  for (const file of report.files) {
    lines.push(
      `  ${file.path}: ${file.kind}, ${file.hunks} conflict hunk(s)`,
      `    ours: ${file.oursCommits.slice(0, 5).join('; ') || '(none)'}`,
      `    theirs: ${file.theirsCommits.slice(0, 5).join('; ') || '(none)'}`,
    );
  }
  lines.push('resolve each file, git_stage it, then continue; or abort');
  return lines.join('\n');
}
