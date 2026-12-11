// The built-in rules of the safety gate. Command rules see one simple command (src/shell.ts); path rules see one path
// with its access. Rule ideas follow cc-safety-net (MIT, https://github.com/kenryu42/cc-safety-net); no code is copied.
import { matchesGlob } from './glob.ts';
import { commandName } from './shell.ts';
import type { SimpleCommand } from './shell.ts';

export type Action = 'allow' | 'ask' | 'block';
export type Access = 'read' | 'write' | 'any';

export interface CommandRule {
  id: string;
  action: Action;
  reason: string;
  matches(cmd: SimpleCommand): boolean;
}

export interface PathSubject {
  absolute: string;
  relative: string;
}

export interface PathRule {
  id: string;
  action: Action;
  access: Access;
  reason: string;
  matches(path: PathSubject): boolean;
}

export interface PathContext {
  /** The agent's user config dir (getConfigDir()). */
  configDir: string;
  /** The project's agent config dir (<cwd>/<CONFIG_DIR_NAME>). */
  projectConfigDir: string;
}

const STRICTNESS: Record<Action, number> = { allow: 0, ask: 1, block: 2 };

export function stricter(a: Action, b: Action): Action {
  return STRICTNESS[b] > STRICTNESS[a] ? b : a;
}

/** Whether `args` has a short flag (alone or combined, as in -rf) or a long flag (also as --name=value). */
function hasFlag(
  args: ReadonlyArray<string>,
  short: string,
  long: ReadonlyArray<string> = [],
): boolean {
  return args.some((arg) => {
    if (arg.startsWith('--')) {
      return long.some((name) => arg === name || arg.startsWith(`${name}=`));
    }
    return (
      /^-[a-zA-Z]+$/.test(arg) && short.split('').some((c) => arg.includes(c))
    );
  });
}

const GIT_OPTIONS_WITH_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
]);

/** The git subcommand and its arguments, after git's global options. */
function git(
  cmd: SimpleCommand,
): { sub: string; args: Array<string> } | undefined {
  if (commandName(cmd.argv) !== 'git') {
    return undefined;
  }
  let i = 1;
  while (i < cmd.argv.length && (cmd.argv[i] ?? '').startsWith('-')) {
    i += GIT_OPTIONS_WITH_VALUE.has(cmd.argv[i] ?? '') ? 2 : 1;
  }
  const sub = cmd.argv[i];
  return sub === undefined ? undefined : { sub, args: cmd.argv.slice(i + 1) };
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
const INTERPRETERS = new Set([
  ...SHELLS,
  'python',
  'python3',
  'node',
  'perl',
  'ruby',
  'bun',
  'deno',
]);
const REMOVE = new Set([
  'rm',
  'remove-item',
  'ri',
  'del',
  'erase',
  'rd',
  'rmdir',
]);

export const BUILTIN_COMMAND_RULES: ReadonlyArray<CommandRule> = [
  {
    id: 'rm-recursive',
    action: 'ask',
    reason: 'deletes files recursively, which cannot be undone',
    matches(cmd) {
      const name = commandName(cmd.argv).toLowerCase();
      if (!REMOVE.has(name)) {
        return false;
      }
      const args = cmd.argv.slice(1);
      const posix = name === 'rm' && hasFlag(args, 'rR', ['--recursive']);
      return (
        posix ||
        args.some(
          (arg) =>
            /^-recurse$/i.test(arg) || (name !== 'rm' && /^-r$/i.test(arg)),
        )
      );
    },
  },
  {
    id: 'find-delete',
    action: 'ask',
    reason: 'deletes every file find matches, which cannot be undone',
    matches: (cmd) =>
      commandName(cmd.argv) === 'find' && cmd.argv.includes('-delete'),
  },
  {
    id: 'git-reset-hard',
    action: 'ask',
    reason: 'discards uncommitted changes',
    matches(cmd) {
      const g = git(cmd);
      return (
        g?.sub === 'reset' &&
        hasFlag(g.args, '', ['--hard', '--merge', '--keep'])
      );
    },
  },
  {
    id: 'git-discard-changes',
    action: 'ask',
    reason: 'discards uncommitted changes or stashes',
    matches(cmd) {
      const g = git(cmd);
      if (!g) {
        return false;
      }
      switch (g.sub) {
        case 'checkout':
          return (
            hasFlag(g.args, 'f', ['--force', '--pathspec-from-file']) ||
            g.args.includes('--')
          );
        case 'restore':
          // --staged alone only unstages; anything touching the worktree discards changes.
          return (
            !hasFlag(g.args, 'S', ['--staged']) ||
            hasFlag(g.args, 'W', ['--worktree'])
          );
        case 'switch':
          return hasFlag(g.args, 'f', ['--force', '--discard-changes']);
        case 'stash':
          return g.args[0] === 'drop' || g.args[0] === 'clear';
        default:
          return false;
      }
    },
  },
  {
    id: 'git-clean',
    action: 'ask',
    reason: 'deletes untracked files, which cannot be undone',
    matches(cmd) {
      const g = git(cmd);
      return g?.sub === 'clean' && hasFlag(g.args, 'f', ['--force']);
    },
  },
  {
    id: 'git-push-force',
    action: 'ask',
    reason: 'rewrites or deletes history on the remote',
    matches(cmd) {
      const g = git(cmd);
      if (g?.sub !== 'push') {
        return false;
      }
      return (
        hasFlag(g.args, 'fd', [
          '--force',
          '--force-with-lease',
          '--force-if-includes',
          '--mirror',
          '--delete',
          '--prune',
        ]) || g.args.some((arg) => /^[+:]/.test(arg))
      );
    },
  },
  {
    id: 'git-branch-force-delete',
    action: 'ask',
    reason: 'deletes a branch even if it is not merged',
    matches(cmd) {
      const g = git(cmd);
      if (g?.sub !== 'branch') {
        return false;
      }
      return (
        g.args.some((arg) => /^-[a-zA-Z]*D/.test(arg)) ||
        (hasFlag(g.args, 'd', ['--delete']) &&
          hasFlag(g.args, 'f', ['--force']))
      );
    },
  },
  {
    id: 'git-history-rewrite',
    action: 'ask',
    reason: 'rewrites or deletes repository history',
    matches(cmd) {
      const g = git(cmd);
      if (!g) {
        return false;
      }
      return (
        g.sub === 'filter-branch' ||
        g.sub === 'filter-repo' ||
        (g.sub === 'reflog' &&
          (g.args[0] === 'expire' || g.args[0] === 'delete')) ||
        (g.sub === 'update-ref' && hasFlag(g.args, 'd', ['--delete']))
      );
    },
  },
  {
    id: 'sql-destructive',
    action: 'ask',
    reason: 'drops or empties database objects',
    matches(cmd) {
      const text = [...cmd.argv, ...cmd.heredocs].join(' ');
      if (
        /\b(drop\s+(table|database|schema|view|index|collection)|truncate\s+(table\s+)?[\w."`]+)/i.test(
          text,
        )
      ) {
        return true;
      }
      // A DELETE with no WHERE before the statement ends (at ";" or the end of the text).
      return [...text.matchAll(/\bdelete\s+from\s+[\w."`]+[^;]*/gi)].some(
        ([statement]) => !/\bwhere\b/i.test(statement),
      );
    },
  },
  {
    id: 'disk-write',
    action: 'ask',
    reason: 'can destroy a disk, partition or filesystem',
    matches(cmd) {
      const name = commandName(cmd.argv);
      if (
        /^mkfs(\..+)?$/.test(name) ||
        ['wipefs', 'fdisk', 'sfdisk', 'parted', 'shred'].includes(name)
      ) {
        return true;
      }
      if (name === 'dd') {
        return cmd.argv.some((arg) => arg.startsWith('of='));
      }
      return (
        name === 'diskutil' &&
        /^(erase|partition|zero|randomdisk|secureerase|reformat)/i.test(
          cmd.argv[1] ?? '',
        )
      );
    },
  },
  {
    id: 'permission-change',
    action: 'ask',
    reason:
      'changes permissions or ownership recursively or opens them to everyone',
    matches(cmd) {
      const name = commandName(cmd.argv);
      if (!['chmod', 'chown', 'chgrp'].includes(name)) {
        return false;
      }
      const args = cmd.argv.slice(1);
      return (
        hasFlag(args, 'R', ['--recursive']) ||
        (name === 'chmod' &&
          args.some((arg) => /^(0?777|a\+rwx|o\+w|ugo\+rwx)$/.test(arg)))
      );
    },
  },
  {
    id: 'privilege-escalation',
    action: 'ask',
    reason: 'runs a command with elevated privileges',
    matches: (cmd) =>
      ['sudo', 'doas', 'su', 'pkexec'].includes(commandName(cmd.argv)),
  },
  {
    id: 'pipe-to-shell',
    action: 'ask',
    reason: 'runs a script downloaded from the network',
    matches(cmd) {
      if (!INTERPRETERS.has(commandName(cmd.argv))) {
        return false;
      }
      for (let up = cmd.pipedFrom; up; up = up.pipedFrom) {
        if (['curl', 'wget', 'fetch'].includes(commandName(up.argv))) {
          return true;
        }
      }
      return false;
    },
  },
  {
    id: 'nesting-too-deep',
    action: 'ask',
    reason:
      'nests commands (bash -c, eval, $(…)) deeper than the safety gate reads, so they were not checked',
    matches: (cmd) => cmd.tooDeep === true,
  },
];

const SECRET_INCLUDE = [
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  '*.keystore',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  '.netrc',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  '.pgpass',
  '**/.aws/credentials',
  '**/.ssh',
  '**/.ssh/**',
  '**/.gnupg',
  '**/.gnupg/**',
  '**/.docker/config.json',
  '**/.kube/config',
];
const SECRET_EXCLUDE = [
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  '*.pub',
  '**/.ssh/known_hosts',
  '**/.ssh/config',
];

function under(dir: string, absolute: string): boolean {
  return absolute === dir || absolute.startsWith(`${dir}/`);
}

export function builtinPathRules(ctx: PathContext): Array<PathRule> {
  return [
    {
      id: 'secret-files',
      action: 'block',
      access: 'any',
      reason: 'is a secret file (credentials or keys)',
      matches: ({ absolute, relative }) =>
        absolute === `${ctx.configDir}/auth.json` ||
        (SECRET_INCLUDE.some((glob) => matchesGlob(glob, absolute, relative)) &&
          !SECRET_EXCLUDE.some((glob) =>
            matchesGlob(glob, absolute, relative),
          )),
    },
    {
      id: 'git-internals',
      action: 'ask',
      access: 'write',
      reason: "is inside a repository's .git directory",
      matches: ({ absolute, relative }) =>
        matchesGlob('**/.git/**', absolute, relative),
    },
    {
      id: 'agent-config',
      action: 'ask',
      access: 'write',
      reason: "is the agent's own configuration",
      matches: ({ absolute }) =>
        under(ctx.configDir, absolute) || under(ctx.projectConfigDir, absolute),
    },
  ];
}

/** Built-in rule id → its default action. */
export const BUILTIN_DEFAULTS: ReadonlyMap<string, Action> = new Map<
  string,
  Action
>([
  ...BUILTIN_COMMAND_RULES.map((rule): [string, Action] => [
    rule.id,
    rule.action,
  ]),
  ...builtinPathRules({ configDir: '/', projectConfigDir: '/' }).map(
    (rule): [string, Action] => [rule.id, rule.action],
  ),
]);
