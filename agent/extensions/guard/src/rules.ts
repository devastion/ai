export type Action = 'allow' | 'ask' | 'deny';
/** `path` applies to both `read-path` and `write-path` calls. */
export type RuleKind = 'shell' | 'read-path' | 'write-path' | 'path';
export type RuleSource = 'default' | 'global' | 'project';

export type Rule = {
  readonly id: string;
  readonly kind: RuleKind;
  readonly action: Action;
  /** Shell: case-insensitive regex sources. Path: globs. A rule hits when any entry matches. */
  readonly match: readonly string[];
  /** Path globs that exempt a path from this rule. */
  readonly except?: readonly string[];
  /** Shell only: test `match` against the full command instead of every segment. */
  readonly fullCommandOnly?: true;
  /** Shell only: treat `match` as path globs and test them against path-like tokens. */
  readonly pathTokens?: true;
  /** Path only: hit every path outside the allowed roots; `match` is unused. */
  readonly outsideRoots?: true;
  readonly reason: string;
};

const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`;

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

export const UNPARSABLE_RULE_ID = 'shell.unparsable';

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- a rest parameter is always a fresh array
function shell(id: string, reason: string, ...match: string[]): Rule {
  return { id, kind: 'shell', action: 'ask', match, reason };
}

const SHELL_DESTRUCTIVE: readonly Rule[] = [
  shell(
    'fs.rm-recursive-force',
    'Recursive forced deletion',
    String.raw`(?:^|[\s;&|("'\x60])rm(?=\s)(?=[^\n]*\s(?:-[a-z]*r[a-z]*|--recursive)(?![\w-]))(?=[^\n]*\s(?:-[a-z]*f[a-z]*|--force)(?![\w-]))`,
  ),
  shell(
    'fs.find-delete',
    'find with delete or exec rm',
    String.raw`\bfind\b[^\n]*\s(?:-delete\b|-exec(?:dir)?\s+rm\b)`,
  ),
  {
    ...shell(
      'fs.xargs-rm',
      'Piping into xargs rm',
      String.raw`\|\s*xargs\b[^\n|]*(?:^|[\s;&|(])rm\b`,
    ),
    fullCommandOnly: true,
  },
  shell(
    'fs.disk',
    'Disk or filesystem destruction',
    String.raw`\bmkfs(?:\.\w+)?\b`,
    String.raw`\bdd\b[^\n]*\bof=/dev/`,
    String.raw`>\s*/dev/(?:sd|hd|vd|nvme|disk)`,
    String.raw`(?:^|[\s;&|(])(?:shred|wipefs)\b`,
  ),
  shell(
    'fs.chmod-recursive',
    'Recursive permission or ownership change',
    String.raw`\b(?:chmod|chown)\b(?=[^\n]*\s(?-i:-[a-zA-Z]*R[a-zA-Z]*|--recursive)(?![\w-]))`,
  ),
  shell(
    'git.force-push',
    'Force push',
    `${GIT}push\\b[^\\n]*(?:\\s--force\\b|\\s-[a-z]*f[a-z]*(?![\\w-])|\\s\\+\\S)`,
  ),
  shell('git.reset-hard', 'git reset --hard discards work', `${GIT}reset\\b[^\\n]*\\s--hard\\b`),
  shell('git.clean', 'git clean deletes untracked files', `${GIT}clean\\s+(?:-[a-z]*f|--force)`),
  shell(
    'git.discard',
    'Discarding working tree changes',
    `${GIT}checkout\\s+(?:-f\\s+)?(?:--\\s+)?\\.(?:\\s|$)`,
    `${GIT}restore\\s+(?:(?!--staged)\\S+\\s+)*\\.(?:\\s|$)`,
    `${GIT}restore\\b[^\\n]*--worktree[^\\n]*\\s\\.(?:\\s|$)`,
  ),
  shell(
    'git.branch-delete',
    'Force-deleting a branch',
    `${GIT}branch\\s+(?:[^\\n]*\\s)?(?-i:-[a-zA-Z]*D[a-zA-Z]*)(?![\\w-])`,
  ),
  shell('git.history-rewrite', 'Rewriting Git history', `${GIT}filter-(?:branch|repo)\\b`),
  shell(
    'db.drop',
    'Dropping or truncating database objects',
    String.raw`\b(?:drop\s+(?:database|table|schema)|truncate\s+table)\b`,
  ),
  shell(
    'sys.power',
    'Shutting down or rebooting the machine',
    String.raw`^\s*(?:sudo\s+)?(?:shutdown|reboot|halt|poweroff)\b`,
  ),
  shell('sys.fork-bomb', 'Fork bomb', String.raw`:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:`),
  shell(
    'ps.remove-recurse',
    'Recursive forced deletion (PowerShell or cmd)',
    String.raw`\bRemove-Item\b(?=[^\n]*\s-Recurse\b)(?=[^\n]*\s-Force\b)`,
    String.raw`\b(?:rd|rmdir)(?=[^\n]*\s/s\b)(?=[^\n]*\s/q\b)`,
  ),
];

const SHELL_PUBLISHING: readonly Rule[] = [
  shell('pub.git-push', 'Pushing to a remote', `${GIT}push\\b`),
  shell(
    'pub.npm',
    'Publishing a package',
    String.raw`\b(?:npm|pnpm|yarn(?:\s+npm)?)\s+publish\b`,
    String.raw`\buv\s+publish\b`,
    String.raw`\btwine\s+upload\b`,
  ),
  shell(
    'pub.gh',
    'GitHub change with external effect',
    String.raw`\bgh\s+(?:pr\s+(?:create|merge)|release\s+create|repo\s+delete)\b`,
    String.raw`\bgh\s+api\b[^\n]*(?:-X|--method)[\s=]*(?:POST|PUT|PATCH|DELETE)\b`,
  ),
  shell('pub.container', 'Pushing a container image', String.raw`\b(?:docker|podman)\s+push\b`),
  shell(
    'infra.apply',
    'Infrastructure change',
    String.raw`\bterraform\s+(?:apply|destroy)\b`,
    String.raw`\bkubectl\s+(?:apply|delete|scale|rollout)\b`,
    String.raw`\bhelm\s+(?:install|upgrade|uninstall)\b`,
  ),
  shell(
    'net.mutating-http',
    'HTTP request that changes remote state',
    String.raw`\bcurl\b(?=[^\n]*\s(?:-X\s*(?:POST|PUT|PATCH|DELETE)\b|--request[\s=]+(?:POST|PUT|PATCH|DELETE)\b|--data[\w-]*|--form\b|--upload-file\b|(?-i:-[a-zA-Z]*[dFT])(?![\w-])))`,
    String.raw`\bwget\b[^\n]*\s--post-\w+`,
  ),
];

const INTERPRETERS = String.raw`(?:(?:\w*/)*(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node)`;

const SHELL_PRIVILEGE: readonly Rule[] = [
  shell(
    'priv.sudo',
    'Privilege escalation',
    String.raw`^\s*(?:\w+=\S*\s+)*(?:sudo|su|doas)(?:\s|$)`,
  ),
  {
    ...shell(
      'rce.pipe-to-shell',
      'Piping content into a shell or interpreter',
      String.raw`\|\s*(?:sudo\s+)?${INTERPRETERS}\b`,
      String.raw`\b(?:ba|z)?sh\s+-c\s+["']?\$\(\s*(?:curl|wget)\b`,
      String.raw`\b(?:iex|invoke-expression)\b[^\n]*\b(?:irm|iwr|invoke-restmethod|invoke-webrequest|curl|wget)\b`,
      String.raw`\b(?:irm|iwr|invoke-restmethod|invoke-webrequest)\b[^\n]*\|\s*(?:iex|invoke-expression)\b`,
    ),
    fullCommandOnly: true,
  },
  {
    ...shell(
      'rce.eval-encoded',
      'Executing decoded or generated code',
      String.raw`\bbase64\s+(?:-d|-D|--decode)\b[^\n]*\|\s*(?:sudo\s+)?${INTERPRETERS}\b`,
      String.raw`\beval\s+["']?\$\(`,
    ),
    fullCommandOnly: true,
  },
];

const SHELL_SECRETS: readonly Rule[] = [
  {
    id: 'secret.shell-ref',
    kind: 'shell',
    action: 'ask',
    match: [...DOTENV_GLOBS, ...KEY_GLOBS, ...CREDENTIAL_GLOBS],
    except: DOTENV_EXCEPT,
    pathTokens: true,
    reason: 'Command references a secret file',
  },
  shell(
    'secret.env-dump',
    'Command exposes environment secrets',
    String.raw`^\s*(?:env|printenv|set)\s*$`,
    String.raw`\becho\b[^\n]*\$\{?\w*(?:TOKEN|KEY|SECRET|PASSWORD)`,
  ),
  shell(UNPARSABLE_RULE_ID, 'Command could not be parsed safely', '^__UNPARSABLE__$'),
];

const PATH_RULES: readonly Rule[] = [
  {
    id: 'secret.dotenv',
    kind: 'path',
    action: 'deny',
    match: DOTENV_GLOBS,
    except: DOTENV_EXCEPT,
    reason: 'Dotenv files hold secrets',
  },
  {
    id: 'secret.keys',
    kind: 'path',
    action: 'deny',
    match: KEY_GLOBS,
    reason: 'Private key material',
  },
  {
    id: 'secret.credentials',
    kind: 'path',
    action: 'deny',
    match: CREDENTIAL_GLOBS,
    reason: 'Credential store',
  },
  {
    id: 'write.git-internals',
    kind: 'write-path',
    action: 'deny',
    match: ['**/.git/**'],
    reason: 'Writing inside .git',
  },
  {
    id: 'write.outside-roots',
    kind: 'write-path',
    action: 'ask',
    match: [],
    outsideRoots: true,
    reason: 'Write outside the working directory',
  },
  {
    id: 'write.lockfile',
    kind: 'write-path',
    action: 'ask',
    match: ['**/package-lock.json', '**/pnpm-lock.yaml', '**/yarn.lock', '**/uv.lock'],
    reason: 'Writing a lockfile',
  },
];

/**
 * Order matters: when several rules of the same action hit, the first one is reported, so
 * specific rules (`git.force-push`) come before general ones (`pub.git-push`).
 */
export const DEFAULT_RULES: readonly Rule[] = [
  ...SHELL_DESTRUCTIVE,
  ...SHELL_PUBLISHING,
  ...SHELL_PRIVILEGE,
  ...SHELL_SECRETS,
  ...PATH_RULES,
];
