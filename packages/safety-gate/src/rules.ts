import { couldMatchGlob, couldMatchPath, matchesGlob } from './glob.ts';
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

export interface ToolRule {
  id: string;
  action: Action;
  reason: string;
  matches(toolName: string): boolean;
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
  couldMatch(pattern: PathSubject): boolean;
}

export interface PathContext {
  configDir: string;
  projectConfigDir: string;
}

const STRICTNESS: Record<Action, number> = { allow: 0, ask: 1, block: 2 };

export function stricter(a: Action, b: Action): Action {
  return STRICTNESS[b] > STRICTNESS[a] ? b : a;
}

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

const RUNNERS = new Set([
  'npx',
  'pnpx',
  'bunx',
  'pnpm',
  'yarn',
  'npm',
  'bun',
  'vp',
  'vpx',
  'uv',
  'uvx',
]);
const RUNNER_STEPS = new Set(['exec', 'dlx', 'x', 'run', 'tool']);

function program(
  cmd: SimpleCommand,
  names: ReadonlyArray<string>,
): { name: string; args: Array<string> } | undefined {
  const first = commandName(cmd.argv);
  if (names.includes(first)) {
    return { name: first, args: cmd.argv.slice(1) };
  }
  if (!RUNNERS.has(first)) {
    return undefined;
  }
  for (let i = 1; i < cmd.argv.length; i += 1) {
    const word = cmd.argv[i] ?? '';
    const name = commandName([word]);
    if (names.includes(name)) {
      return { name, args: cmd.argv.slice(i + 1) };
    }
    if (!word.startsWith('-') && !RUNNER_STEPS.has(word)) {
      return undefined;
    }
  }
  return undefined;
}

function lower(args: ReadonlyArray<string>): Array<string> {
  return args.map((arg) => arg.toLowerCase());
}

function hasSequence(
  args: ReadonlyArray<string>,
  sequence: ReadonlyArray<string>,
): boolean {
  return args.some((_, i) => sequence.every((word, j) => args[i + j] === word));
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
interface InlineCode {
  code: RegExp;
  withValue: ReadonlySet<string>;
}

const INLINE_CODE = new Map<string, InlineCode>([
  ['python', { code: /^-[A-Za-z]*c$/, withValue: new Set(['-W', '-X']) }],
  ['python3', { code: /^-[A-Za-z]*c$/, withValue: new Set(['-W', '-X']) }],
  [
    'node',
    {
      code: /^(-[A-Za-z]*[ep]|--eval|--print)(=|$)/,
      withValue: new Set(['-r', '--require', '--import', '-C', '--loader']),
    },
  ],
  [
    'bun',
    {
      code: /^(-e|-p|--eval|--print)(=|$)/,
      withValue: new Set(['-r', '--preload', '--cwd']),
    },
  ],
  ['perl', { code: /^-[A-Za-z]*[eE]$/, withValue: new Set(['-I', '-M']) }],
  ['ruby', { code: /^-[A-Za-z]*e$/, withValue: new Set(['-I', '-r']) }],
  ['deno', { code: /^eval$/, withValue: new Set() }],
]);

function runsInlineCode(
  spec: InlineCode,
  args: ReadonlyArray<string>,
  heredoc: boolean,
): boolean {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (spec.code.test(arg)) {
      return true;
    }
    if (!arg.startsWith('-') || arg === '-' || arg === '--') {
      return heredoc && arg === '-';
    }
    if (spec.withValue.has(arg)) {
      i += 1;
    }
  }
  return heredoc;
}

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
    id: 'inline-code',
    action: 'ask',
    reason: 'runs inline code the safety gate cannot check',
    matches(cmd) {
      const run = program(cmd, [...INLINE_CODE.keys()]);
      const spec = INLINE_CODE.get(run?.name ?? '');
      return (
        run !== undefined &&
        spec !== undefined &&
        runsInlineCode(
          spec,
          run.args,
          run.name !== 'deno' && cmd.heredocs.length > 0,
        )
      );
    },
  },
  {
    id: 'rsync-delete',
    action: 'ask',
    reason: 'deletes files at the destination that the source lacks',
    matches: (cmd) =>
      commandName(cmd.argv) === 'rsync' &&
      cmd.argv.some((arg) => arg.startsWith('--delete')),
  },
  {
    id: 'truncate',
    action: 'ask',
    reason: 'cuts files to a size, discarding their contents',
    matches: (cmd) => commandName(cmd.argv) === 'truncate',
  },
  {
    id: 'infra-destroy',
    action: 'ask',
    reason: 'destroys infrastructure or cluster resources',
    matches(cmd) {
      const run = program(cmd, [
        'terraform',
        'tofu',
        'terragrunt',
        'pulumi',
        'kubectl',
        'helm',
      ]);
      if (!run) {
        return false;
      }
      switch (run.name) {
        case 'kubectl':
          return run.args.includes('delete');
        case 'helm':
          return run.args.includes('uninstall') || run.args.includes('delete');
        case 'pulumi':
          return run.args.includes('destroy');
        default:
          return (
            run.args.includes('destroy') ||
            run.args.includes('-destroy') ||
            run.args.includes('--destroy')
          );
      }
    },
  },
  {
    id: 'container-prune',
    action: 'ask',
    reason: 'deletes containers, images, volumes or their data',
    matches(cmd) {
      const run = program(cmd, ['docker', 'podman']);
      if (!run) {
        return false;
      }
      const args = lower(run.args);
      return (
        args.includes('prune') ||
        hasSequence(args, ['volume', 'rm']) ||
        hasSequence(args, ['volume', 'remove'])
      );
    },
  },
  {
    id: 'db-destructive-cli',
    action: 'ask',
    reason: 'drops, flushes or resets a database',
    matches(cmd) {
      const run = program(cmd, ['dropdb', 'redis-cli', 'prisma']);
      if (!run) {
        return false;
      }
      const args = lower(run.args);
      switch (run.name) {
        case 'dropdb':
          return true;
        case 'redis-cli':
          return args.includes('flushall') || args.includes('flushdb');
        default:
          return (
            hasSequence(args, ['migrate', 'reset']) ||
            (hasSequence(args, ['db', 'push']) &&
              args.includes('--force-reset'))
          );
      }
    },
  },
  {
    id: 'cloud-delete',
    action: 'ask',
    reason: 'deletes cloud storage recursively',
    matches(cmd) {
      const run = program(cmd, ['aws', 'gsutil', 'gcloud']);
      if (!run) {
        return false;
      }
      const args = run.args;
      switch (run.name) {
        case 'aws':
          return (
            (hasSequence(args, ['s3', 'rm']) && args.includes('--recursive')) ||
            (hasSequence(args, ['s3', 'rb']) && args.includes('--force'))
          );
        case 'gsutil':
          return (
            args.includes('rm') &&
            args.some((arg) => /^-[a-zA-Z]*[rR]/.test(arg))
          );
        default:
          return (
            hasSequence(args, ['storage', 'rm']) &&
            hasFlag(args, 'rR', ['--recursive'])
          );
      }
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

const DESTRUCTIVE_WORDS = new Set([
  'delete',
  'drop',
  'destroy',
  'purge',
  'truncate',
  'wipe',
]);

function nameWords(toolName: string): Array<string> {
  return toolName
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

export const BUILTIN_TOOL_RULES: ReadonlyArray<ToolRule> = [
  {
    id: 'destructive-tool-name',
    action: 'ask',
    reason: 'is a tool whose name says it deletes or destroys data',
    matches: (toolName) =>
      nameWords(toolName).some((word) => DESTRUCTIVE_WORDS.has(word)),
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
      couldMatch: ({ absolute, relative }) =>
        couldMatchPath(absolute, `${ctx.configDir}/auth.json`, false) ||
        (SECRET_INCLUDE.some((glob) =>
          couldMatchGlob(glob, absolute, relative),
        ) &&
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
      couldMatch: ({ absolute, relative }) =>
        couldMatchGlob('**/.git/**', absolute, relative),
    },
    {
      id: 'agent-config',
      action: 'ask',
      access: 'write',
      reason: "is the agent's own configuration",
      matches: ({ absolute }) =>
        under(ctx.configDir, absolute) || under(ctx.projectConfigDir, absolute),
      couldMatch: ({ absolute }) =>
        couldMatchPath(absolute, ctx.configDir, true) ||
        couldMatchPath(absolute, ctx.projectConfigDir, true),
    },
  ];
}

export const BUILTIN_DEFAULTS: ReadonlyMap<string, Action> = new Map<
  string,
  Action
>([
  ...[...BUILTIN_COMMAND_RULES, ...BUILTIN_TOOL_RULES].map(
    (rule): [string, Action] => [rule.id, rule.action],
  ),
  ...builtinPathRules({ configDir: '/', projectConfigDir: '/' }).map(
    (rule): [string, Action] => [rule.id, rule.action],
  ),
]);
