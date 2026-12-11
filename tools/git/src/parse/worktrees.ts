export interface LinkedWorktree {
  path: string;
  branch: string | undefined;
  head: string | undefined;
  prunable: boolean;
}

export function parseWorktrees(porcelain: string): Array<LinkedWorktree> {
  const worktrees: Array<LinkedWorktree> = [];
  for (const block of porcelain.split('\n\n')) {
    const lines = block.split('\n');
    const path = lines
      .find((line) => line.startsWith('worktree '))
      ?.slice('worktree '.length);
    if (path === undefined) {
      continue;
    }
    const ref = lines
      .find((line) => line.startsWith('branch '))
      ?.slice('branch '.length);
    const head = lines
      .find((line) => line.startsWith('HEAD '))
      ?.slice('HEAD '.length);
    worktrees.push({
      path,
      branch: ref?.replace(/^refs\/heads\//, ''),
      head,
      prunable: lines.some((line) => line.startsWith('prunable')),
    });
  }
  return worktrees;
}
