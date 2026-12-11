export const initRepo = (
  subject = 'Initial commit',
  exclude: ReadonlyArray<string> = [],
): Array<string> => [
  'git init -q -b main',
  'git config user.name Eval',
  'git config user.email eval@example.com',
  ...['.eval-setup.log', ...exclude].map(
    (path) => `echo ${path} >> .git/info/exclude`,
  ),
  'git add -A',
  `git commit -qm "${subject}"`,
];

export const append = (file: string, line: string): string =>
  String.raw`printf '%s\n' "${line}" >> ${file}`;
