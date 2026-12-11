import { runGit } from './run.ts';

export interface RepoInfo {
  ok: true;
  toplevel: string;
  gitDir: string;
  commonDir: string;
  linked: boolean;
}

export interface Unavailable {
  ok: false;
  reason: string;
}

export async function repoInfo(
  cwd: string,
  signal?: AbortSignal,
): Promise<RepoInfo | Unavailable> {
  const run = await runGit(
    cwd,
    [
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--absolute-git-dir',
      '--git-common-dir',
    ],
    { signal },
  );
  if (run.missing) {
    return { ok: false, reason: 'git is not installed or not on PATH' };
  }
  if (!run.ok) {
    return { ok: false, reason: 'not inside a git working tree' };
  }
  const [toplevel = '', gitDir = '', commonDir = ''] = run.stdout
    .trim()
    .split('\n');
  if (toplevel === '' || gitDir === '' || commonDir === '') {
    return { ok: false, reason: 'not inside a git working tree' };
  }
  return {
    ok: true,
    toplevel,
    gitDir,
    commonDir,
    linked: gitDir !== commonDir,
  };
}
