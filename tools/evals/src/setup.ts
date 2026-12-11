// Setup commands shared by the cases that need a Git repository. A fixture
// cannot hold a .git directory, so setup builds it. The setup log is written
// into the workspace before git init, so it is excluded.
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

// Appends a line to a file; the line must not hold a double quote or `$`.
export const append = (file: string, line: string): string =>
  String.raw`printf '%s\n' "${line}" >> ${file}`;
