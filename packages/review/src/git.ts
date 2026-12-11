import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Exec = ExtensionAPI['exec'];

export interface PrInfo {
  title: string;
  base: string;
  head: string;
}

export interface CommitRef {
  sha: string;
  title: string;
}

const RECENT_COMMITS = 20;

async function output(
  exec: Exec,
  cwd: string,
  command: string,
  args: Array<string>,
): Promise<string> {
  const result = await exec(command, args, { cwd });
  if (result.code !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

async function probe(
  exec: Exec,
  cwd: string,
  args: Array<string>,
): Promise<string | undefined> {
  const result = await exec('git', args, { cwd });
  return result.code === 0 ? result.stdout.trim() : undefined;
}

async function refExists(
  exec: Exec,
  cwd: string,
  ref: string,
): Promise<boolean> {
  return (
    (await probe(exec, cwd, ['rev-parse', '--verify', '--quiet', ref])) !==
    undefined
  );
}

function lines(text: string): Array<string> {
  return text.split('\n').filter((line) => line !== '');
}

function isPrFields(value: unknown): value is {
  title: string;
  baseRefName: string;
  headRefName: string;
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'title' in value &&
    typeof value.title === 'string' &&
    'baseRefName' in value &&
    typeof value.baseRefName === 'string' &&
    'headRefName' in value &&
    typeof value.headRefName === 'string'
  );
}

export async function isRepo(exec: Exec, cwd: string): Promise<boolean> {
  return (
    (await probe(exec, cwd, ['rev-parse', '--is-inside-work-tree'])) === 'true'
  );
}

export async function isDirty(
  exec: Exec,
  cwd: string,
  includeUntracked: boolean,
): Promise<boolean> {
  const args = includeUntracked
    ? ['status', '--porcelain']
    : ['status', '--porcelain', '--untracked-files=no'];
  return (await output(exec, cwd, 'git', args)).trim() !== '';
}

export async function currentBranch(
  exec: Exec,
  cwd: string,
): Promise<string | null> {
  return (
    (await probe(exec, cwd, ['symbolic-ref', '--short', '-q', 'HEAD'])) ?? null
  );
}

export async function defaultBranch(exec: Exec, cwd: string): Promise<string> {
  const head = await probe(exec, cwd, [
    'symbolic-ref',
    '--short',
    'refs/remotes/origin/HEAD',
  ]);
  if (head !== undefined) {
    return head.replace(/^origin\//, '');
  }
  for (const name of ['main', 'master']) {
    if (await refExists(exec, cwd, `refs/heads/${name}`)) {
      return name;
    }
  }
  return 'main';
}

export async function localBranches(
  exec: Exec,
  cwd: string,
): Promise<Array<string>> {
  return lines(
    await output(exec, cwd, 'git', [
      'for-each-ref',
      '--format=%(refname:short)',
      'refs/heads',
    ]),
  );
}

export async function recentCommits(
  exec: Exec,
  cwd: string,
  count: number = RECENT_COMMITS,
): Promise<Array<CommitRef>> {
  return lines(
    await output(exec, cwd, 'git', ['log', `-n${count}`, '--format=%H %s']),
  ).map((line) => {
    const space = line.indexOf(' ');
    return { sha: line.slice(0, space), title: line.slice(space + 1) };
  });
}

export async function commitTitle(
  exec: Exec,
  cwd: string,
  sha: string,
): Promise<string> {
  return (
    await output(exec, cwd, 'git', [
      'show',
      '--no-patch',
      '--format=%s',
      sha,
      '--',
    ])
  ).trim();
}

async function baseRef(exec: Exec, cwd: string, base: string): Promise<string> {
  const upstream = await probe(exec, cwd, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    `${base}@{upstream}`,
  ]);
  if (upstream !== undefined) {
    return upstream;
  }
  for (const ref of [base, `origin/${base}`]) {
    if (await refExists(exec, cwd, ref)) {
      return ref;
    }
  }
  throw new Error(`No branch named ${base} to compare with`);
}

export async function mergeBase(
  exec: Exec,
  cwd: string,
  base: string,
): Promise<string> {
  const ref = await baseRef(exec, cwd, base);
  return (await output(exec, cwd, 'git', ['merge-base', 'HEAD', ref])).trim();
}

export async function prInfo(
  exec: Exec,
  cwd: string,
  number: number,
): Promise<PrInfo> {
  const json: unknown = JSON.parse(
    await output(exec, cwd, 'gh', [
      'pr',
      'view',
      String(number),
      '--json',
      'title,baseRefName,headRefName',
    ]),
  );
  if (!isPrFields(json)) {
    throw new Error(`gh pr view ${number} returned no pull request fields`);
  }
  return { title: json.title, base: json.baseRefName, head: json.headRefName };
}

export async function checkoutPr(
  exec: Exec,
  cwd: string,
  number: number,
): Promise<void> {
  await output(exec, cwd, 'gh', ['pr', 'checkout', String(number)]);
}

export async function switchTo(
  exec: Exec,
  cwd: string,
  branch: string,
): Promise<void> {
  await output(exec, cwd, 'git', ['switch', branch]);
}
