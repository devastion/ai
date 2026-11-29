/** Globs for files that hold secrets. `guard` denies them; `checkpoint` keeps them out of snapshots. */
export const DOTENV_GLOBS = ['**/.env', '**/.env.*'] as const;
export const DOTENV_EXCEPT = ['**/.env.example', '**/.env.sample', '**/.env.template'] as const;
export const KEY_GLOBS = [
  '**/*.pem',
  '**/*.key',
  '**/id_rsa*',
  '**/id_ed25519*',
  '**/*.p12',
  '**/*.pfx',
] as const;
export const CREDENTIAL_GLOBS = [
  '~/.ssh',
  '~/.ssh/**',
  '~/.aws',
  '~/.aws/**',
  '~/.config/gh/hosts.yml',
  '**/.npmrc',
  '**/.pypirc',
  '**/.netrc',
  '**/.git-credentials',
] as const;

const ANY_DEPTH = '**/';

function toGitignore(glob: string): string | undefined {
  if (!glob.startsWith(ANY_DEPTH) || glob.slice(ANY_DEPTH.length).includes('/')) {
    return undefined;
  }
  return glob.slice(ANY_DEPTH.length);
}

/**
 * The secret globs as gitignore lines. Only globs of the form "any depth, then a name" convert: a pattern
 * without a slash matches at any depth. Home-relative globs such as `~/.ssh` have no place in a project tree.
 * The re-include lines come last because a later gitignore line wins.
 */
export function secretGitignoreLines(): string[] {
  const ignored = [...DOTENV_GLOBS, ...KEY_GLOBS, ...CREDENTIAL_GLOBS].flatMap((glob) => {
    const line = toGitignore(glob);
    return line === undefined ? [] : [line];
  });
  const reincluded = DOTENV_EXCEPT.flatMap((glob) => {
    const line = toGitignore(glob);
    return line === undefined ? [] : [`!${line}`];
  });
  return [...ignored, ...reincluded];
}
