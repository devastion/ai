const COMMANDS = [
  'vim',
  'nvim',
  'vi',
  'nano',
  'emacs',
  'pico',
  'micro',
  'helix',
  'hx',
  'kak',
  'less',
  'more',
  'most',
  'git commit',
  'git rebase',
  'git merge',
  'git cherry-pick',
  'git revert',
  'git add -p',
  'git add --patch',
  'git add -i',
  'git add --interactive',
  'git stash -p',
  'git stash --patch',
  'git reset -p',
  'git reset --patch',
  'git checkout -p',
  'git checkout --patch',
  'git difftool',
  'git mergetool',
  'htop',
  'top',
  'btop',
  'glances',
  'ranger',
  'nnn',
  'lf',
  'mc',
  'vifm',
  'tig',
  'lazygit',
  'gitui',
  'fzf',
  'sk',
  'ssh',
  'telnet',
  'mosh',
  'psql',
  'mysql',
  'sqlite3',
  'mongosh',
  'redis-cli',
  'kubectl edit',
  'kubectl exec -it',
  'docker exec -it',
  'docker run -it',
  'tmux',
  'screen',
  'ncdu',
];

/** Returns the shell command when the user requested interactive execution. */
export function interactiveCommand(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const trimmed = command.trim();
  if (/^i(?:\s|$)/u.test(trimmed)) {
    return trimmed.slice(1).trim();
  }
  const extras = (env['INTERACTIVE_COMMANDS'] ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  const excluded = new Set(
    (env['INTERACTIVE_EXCLUDE'] ?? '').split(',').map((item) => item.trim().toLowerCase()),
  );
  const candidates = [trimmed, trimmed.slice(trimmed.lastIndexOf('|') + 1).trim()];
  return [...COMMANDS, ...extras].some((item) => {
    const name = item.toLowerCase();
    return (
      !excluded.has(name) &&
      candidates.some((candidate) => {
        const lower = candidate.toLowerCase();
        return lower === name || lower.startsWith(`${name} `) || lower.startsWith(`${name}\t`);
      })
    );
  })
    ? trimmed
    : undefined;
}
