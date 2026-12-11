export const BRANCH_FORMAT =
  '%(refname:short)\u001f%(objectname:short)\u001f%(upstream:short)\u001f%(upstream:track,nobracket)\u001f%(worktreepath)\u001f%(HEAD)';

export interface Branch {
  name: string;
  short: string;
  upstream: string | undefined;
  track: string;
  worktree: string | undefined;
  current: boolean;
}

export function parseBranches(output: string): Array<Branch> {
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [
        name = '',
        short = '',
        upstream = '',
        track = '',
        worktree = '',
        head = '',
      ] = line.split('\u001f');
      return {
        name,
        short,
        upstream: upstream === '' ? undefined : upstream,
        track,
        worktree: worktree === '' ? undefined : worktree,
        current: head === '*',
      };
    });
}
