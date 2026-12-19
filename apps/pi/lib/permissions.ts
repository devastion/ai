import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix } from 'node:path';

import { cleanTargets } from '@devastion/shared/git-workspace';
import { asRecord } from '@devastion/shared/json';
import type {
  EventBus,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { createPatch } from 'diff';

import type { SshWorkspace } from './events.ts';
import { isPathWithin, privatePath, resolveToolPath } from './path.ts';
import { redact } from './secrets.ts';
import { segments, executable } from './shell-policy.ts';
import { confirmOverlay } from './ui/confirm-dialog.ts';
import { middle } from './ui/layout.ts';

type Decision = { action: 'block' | 'ask'; reason: string } | undefined;
const block = (reason: string): Decision => ({ action: 'block', reason });
const ask = (reason: string): Decision => ({ action: 'ask', reason });
const unsafe = block('Could not safely analyze this operation.');
const shells = new Set(['bash', 'powershell']);
const files = new Set([
  'read',
  'write',
  'edit',
  'ls',
  'grep',
  'find',
  'git_history',
  'lsp_definition',
  'lsp_references',
  'lsp_hover',
  'lsp_symbols',
]);

// Tools outside these sets reach `denial()` with no rule; they rely on their own confirmation.
export function hasPermissionRule(tool: string) {
  return files.has(tool) || shells.has(tool);
}

function canonical(path: string) {
  let parent = path;
  for (let i = 0; i < 128; i++) {
    if (lstatSync(parent, { throwIfNoEntry: false })) {
      return posix.resolve(realpathSync(parent), posix.relative(parent, path));
    }
    parent = posix.dirname(parent);
  }
  throw new Error('Path too deep');
}

function protectedPath(path: string) {
  return /(?:^|\/)(?:\.git(?:\/|$)|(?:\.pi(?:\/agent)?|\.config\/pi\/agent)\/(?:trust\.json|settings\.json|extensions(?:\/|$)))/iu.test(
    path,
  );
}

function gitRule(args: Array<string>): Decision {
  let i = 0;
  while (args[i]?.startsWith('-')) {
    if (
      [
        '-C',
        '-c',
        '--git-dir',
        '--work-tree',
        '--namespace',
        '--config-env',
      ].includes(args[i] ?? '')
    ) {
      i++;
    }
    i++;
  }
  const command = args[i]?.toLowerCase();
  const flags = args.slice(i + 1);
  if (command === 'push' || command === 'send-pack') {
    return block('Publishing Git changes is forbidden.');
  }
  if (
    (command === 'reset' && flags.includes('--hard')) ||
    (command === 'clean' &&
      !flags.some((arg) => /^-[^-]*n/u.test(arg) || arg === '--dry-run')) ||
    (command === 'checkout' && flags.length > 0) ||
    (command === 'switch' &&
      flags.some((arg) =>
        ['-f', '--force', '--discard-changes'].includes(arg),
      )) ||
    (command === 'commit' && flags.includes('--amend')) ||
    ((command === 'branch' || command === 'tag') &&
      flags.some(
        (arg) =>
          /^-[^-]*[dDf]/u.test(arg) || ['--delete', '--force'].includes(arg),
      )) ||
    (command === 'stash' && ['drop', 'clear'].includes(flags[0] ?? '')) ||
    [
      'restore',
      'rebase',
      'filter-branch',
      'filter-repo',
      'update-ref',
    ].includes(command ?? '')
  ) {
    return ask('Discard changes or rewrite Git history.');
  }
}

function evaluatePermission(
  tool: string,
  input: Record<string, unknown>,
  cwd: string,
  remote?: SshWorkspace | null,
  overwrites?: Set<string>,
  targetsInUse?: Set<string>,
): Decision {
  if (!files.has(tool) && !shells.has(tool)) {
    return;
  }
  if (remote === null) {
    return unsafe;
  }
  try {
    const root = remote?.cwd ?? realpathSync(cwd);
    const home = remote?.home ?? homedir();
    let decision: Decision;
    let budget = 512;
    function apply(rule: Decision) {
      if (decision?.action !== 'block' && rule) {
        decision = rule;
      }
    }
    function check(
      path: string,
      write: boolean,
      deleting = false,
      overwrite = write,
    ) {
      if (--budget < 0 || path.length > 4096) {
        apply(unsafe);
        return;
      }
      const actual = remote ? path : canonical(path);
      const targets = remote ? [path] : [path, actual];
      if (overwrites && overwrite && !deleting && path !== '/dev/null') {
        targetsInUse?.add(actual);
        if (remote) {
          apply(ask('Cannot verify remote overwrite target with local Git.'));
        } else {
          const existing = lstatSync(path, { throwIfNoEntry: false });
          if (existing?.isFile() && existing.nlink === 1) {
            overwrites.add(actual);
          } else if (existing || /[*?[\]{}]/u.test(path)) {
            apply(ask('Overwrite target cannot be verified.'));
          }
        }
      }
      for (const target of targets) {
        if (privatePath(target)) {
          apply(block('Private credential path.'));
        }
        if (write && protectedPath(target)) {
          apply(block('Protected Git or Pi configuration.'));
        }
        if (
          deleting &&
          (isPathWithin(target, root) ||
            target === home ||
            /^\/(?:bin|boot|dev|etc|lib64?|proc|sbin|sys|System|usr)(?:\/|$)/u.test(
              target,
            ))
        ) {
          apply(block('Deletion targets a protected directory.'));
        }
        if (write && target !== '/dev/null' && !isPathWithin(root, target)) {
          apply(ask('Write outside the workspace.'));
        }
      }
    }
    if (files.has(tool)) {
      const path =
        input.path ?? (['grep', 'find', 'ls'].includes(tool) ? '.' : undefined);
      if (typeof path !== 'string' || !path) {
        return unsafe;
      }
      const pattern = tool === 'find' ? input.pattern : input.glob;
      if (typeof pattern === 'string' && privatePath(pattern)) {
        return block('Private search target.');
      }
      check(
        remote ? posix.resolve(root, path) : resolveToolPath(path, root),
        tool === 'edit' || tool === 'write',
      );
      return decision;
    }

    function inspect(command: string, dir: string, depth: number) {
      const parts = depth <= 4 && command.length <= 32_768 && segments(command);
      if (!parts || parts.length > 128) {
        apply(unsafe);
        return;
      }
      let download = false;
      for (const { words, redirects, end } of parts) {
        const { name, args, privileged } = executable(words);
        const shell = /^(?:(?:ba|da|z|k)?sh|pwsh|powershell)$/u.test(name);
        const remove = ['rm', 'rmdir', 'remove-item', 'del', 'unlink'].includes(
          name,
        );
        const write =
          remove ||
          [
            'mv',
            'cp',
            'tee',
            'touch',
            'mkdir',
            'install',
            'truncate',
            'ln',
            'chmod',
            'chown',
          ].includes(name) ||
          (name === 'sed' &&
            args.some((arg) => /^-[^-]*i|^--in-place(?:=|$)/u.test(arg)));
        const resolve = (arg: string) => {
          const path = arg.replace(
            /^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/u,
            () => home,
          );
          if (/\$(?:[\w{?@*#]|$)/u.test(path)) {
            apply(ask('Unresolved shell path.'));
          }
          return posix.resolve(dir, path);
        };
        for (const target of redirects) {
          check(resolve(target.path), target.write);
        }
        if (
          (shell || name === 'iex' || name === 'invoke-expression') &&
          download
        ) {
          apply(block('Downloaded code piped to a shell.'));
        }
        download =
          end === '|' &&
          (download ||
            ['curl', 'wget', 'iwr', 'invoke-webrequest'].includes(name));
        if (
          privileged ||
          [
            'su',
            'chmod',
            'chown',
            'systemctl',
            'launchctl',
            'service',
            'darwin-rebuild',
            'nh',
            'ssh',
          ].includes(name)
        ) {
          apply(ask('Privileged or external system change.'));
        }
        if (['echo', 'printf', 'write-output'].includes(name)) {
          continue;
        }
        if (
          /^(?:mkfs(?:\..*)?|shred|wipefs|git-push)$/u.test(name) ||
          (name === 'dd' && args.some((arg) => arg.startsWith('of=')))
        ) {
          apply(block('Destructive or prohibited operation.'));
        }
        if (name === 'git' || name === 'git.exe') {
          apply(gitRule(args));
        }
        // Any sops subcommand can decrypt, and encrypted files need not have a private-looking name.
        if (name === 'sops') {
          apply(block('Running sops can decrypt secrets.'));
        }
        if (name === 'printenv' || (name === '' && words.includes('env'))) {
          apply(block('Printing environment credentials is forbidden.'));
        }
        if (
          name === 'find' &&
          args.some((arg) => /^-(?:exec|ok)(?:dir)?$/u.test(arg))
        ) {
          apply(ask('Run commands on matching files.'));
        }
        if (name === 'find' && args.includes('-delete')) {
          apply(ask('Delete matching files.'));
          for (const target of args) {
            if (target.startsWith('-')) {
              break;
            }
            check(resolve(target), true, true);
          }
        }
        if (name === 'curl' || name === 'wget') {
          const flag = name === 'curl' ? '-o' : '-O';
          for (const [index, arg] of args.entries()) {
            if (
              arg.startsWith(flag) ||
              /^--(?:output|output-document|output-dir)(?:=|$)/u.test(arg)
            ) {
              const output = arg.startsWith(flag)
                ? arg.slice(2)
                : arg.split('=')[1];
              const path = output || args[index + 1];
              if (path && path !== '-') {
                check(resolve(path), true);
              }
            }
          }
        }
        if (remove) {
          apply(ask('Delete files or directories.'));
        }
        if (
          (['npm', 'pnpm', 'yarn'].includes(name) &&
            args.some((arg) => ['-g', '--global', 'global'].includes(arg))) ||
          (['brew', 'pip', 'pip3'].includes(name) && args.includes('install'))
        ) {
          apply(ask('Global package change.'));
        }
        if (shell) {
          const index = args.findIndex((arg) =>
            /^-[^-]*c[^-]*$|^-command$/iu.test(arg),
          );
          const script = args[index + 1];
          if (index >= 0 && script) {
            inspect(script, dir, depth + 1);
            continue;
          }
          apply(ask('Run a shell script.'));
        }
        if (name === 'eval') {
          inspect(args.join(' '), dir, depth + 1);
        }
        if (name === 'git' && args.some((arg) => arg.startsWith('$'))) {
          apply(ask('Dynamic Git argument.'));
        }
        if (
          name.startsWith('$') ||
          name === 'eval' ||
          (['python', 'python3', 'node', 'ruby', 'perl'].includes(name) &&
            args.some((arg) => /^-[ce]$/u.test(arg)))
        ) {
          apply(ask('Dynamically evaluated command.'));
        }
        let literal = false;
        for (const arg of args) {
          if (!literal && arg === '--') {
            literal = true;
            continue;
          }
          if (!arg || (!literal && arg.startsWith('-') && !arg.includes('='))) {
            continue;
          }
          const value = arg.replace(/^(?:--?[\w-]+|\w+)=/u, '');
          const path = literal || (write && !arg.startsWith('-')) ? arg : value;
          if (privatePath(path) || privatePath(value)) {
            apply(block('Private credential path.'));
          }
          if (
            path.length <= 4096 &&
            !path.includes('\n') &&
            !path.includes('://')
          ) {
            check(
              resolve(
                remove
                  ? path.replace(/(^|\/)\*+$/u, '$1') ||
                      (path.startsWith('/') ? '/' : '.')
                  : path,
              ),
              write,
              remove,
              write &&
                !['touch', 'mkdir', 'chmod', 'chown'].includes(name) &&
                (!['cp', 'install', 'ln'].includes(name) ||
                  arg === args.at(-1)),
            );
          } else if (write) {
            apply(unsafe);
          }
        }
        if (name === 'cd') {
          dir = resolve(args.at(-1) ?? home);
        }
      }
    }
    if (typeof input.command !== 'string' || !input.command.trim()) {
      return unsafe;
    }
    inspect(
      tool === 'powershell'
        ? input.command.replaceAll('\\', '/')
        : input.command,
      root,
      0,
    );
    return decision;
  } catch {
    return unsafe;
  }
}

export type YoloMode = 'off' | 'edits' | 'sandbox' | 'full' | 'all';

// Pi prepends this to local model commands and all user Bash commands.
// Only the policy copy changes here; Pi still executes the original input.
export function effectiveBash(command: string, prefix?: string) {
  return prefix ? `${prefix}\n${command}` : command;
}
export const yoloQuery = 'permissions:yolo:query';

// The reply carries the level and, for a timed grant, its deadline in epoch ms.
export function yoloGrant(events: EventBus) {
  const grant: { mode: YoloMode; until: number | undefined } = {
    mode: 'off',
    until: undefined,
  };
  events.emit(yoloQuery, (mode: YoloMode, until?: number) => {
    grant.mode = mode;
    grant.until = until;
  });
  return grant;
}

const previewLimit = 16_000;

// Shows what an approval would change, redacted and bounded like the command text.
function changePreview(
  tool: string,
  input: Record<string, unknown>,
  mask: (text: string) => string,
) {
  const cap = (text: string) =>
    text.length > previewLimit
      ? `${text.slice(0, previewLimit)}\n[preview truncated]`
      : text;
  if (tool === 'write' && typeof input.content === 'string') {
    return { content: cap(mask(input.content)) };
  }
  if (tool !== 'edit' || !Array.isArray(input.edits)) {
    return {};
  }
  const patches: Array<string> = [];
  let total = 0;
  for (const edit of input.edits as Array<unknown>) {
    const pair = asRecord(edit);
    if (typeof pair?.oldText !== 'string' || typeof pair.newText !== 'string') {
      continue;
    }
    const patch = createPatch(
      String(input.path),
      mask(pair.oldText),
      mask(pair.newText),
      '',
      '',
      { context: 2 },
    );
    total += patch.length;
    if (total > previewLimit) {
      break;
    }
    patches.push(patch);
  }
  return patches.length ? { patch: patches.join('\n') } : {};
}

export function reviewText(value: string) {
  return JSON.stringify(value).replaceAll(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`,
  );
}

export function skipEligibleApprovals(
  rule: Decision,
  tool: string,
  mode: YoloMode,
  remote?: SshWorkspace | null,
  sandbox?: string,
) {
  if (remote !== undefined || mode === 'off') {
    return false;
  }
  if (rule?.action === 'block') {
    return false;
  }
  if (shells.has(tool)) {
    // A sandbox grant is only valid while the sandbox is still active.
    return (
      mode === 'full' ||
      mode === 'all' ||
      (mode === 'sandbox' &&
        sandbox !== undefined &&
        sandbox !== 'off' &&
        sandbox !== 'blocked')
    );
  }
  // Only skip Git cleanliness checks for verified workspace files.
  return !rule && (tool === 'edit' || tool === 'write');
}

export interface ApprovalEntry {
  tool: string;
  preview: string;
  reason: string;
}

export interface Approvals {
  has(key: string): boolean;
  save(key: string, entry: ApprovalEntry): void;
}

// Only a hash is kept, so a stored approval never holds the raw command or path.
function approvalKey(
  tool: string,
  input: Record<string, unknown>,
  cwd: string,
  reason: string,
) {
  if (!shells.has(tool) && tool !== 'edit' && tool !== 'write') {
    return undefined;
  }
  try {
    const root = realpathSync(cwd);
    const subject = shells.has(tool)
      ? input.command
      : typeof input.path === 'string'
        ? resolveToolPath(input.path, root)
        : undefined;
    if (typeof subject !== 'string') {
      return undefined;
    }
    const key = createHash('sha256')
      .update(JSON.stringify([root, tool, subject, reason]))
      .digest('hex');
    return { key, subject };
  } catch {
    return undefined;
  }
}

function alwaysLabel(tool: string, subject: string) {
  if (tool === 'edit' || tool === 'write') {
    return `Always allow ${tool === 'edit' ? 'edits' : 'writes'} to ${middle(subject, 48)} (this session)`;
  }
  return 'Always allow this command (this session)';
}

export async function denial(
  tool: string,
  input: Record<string, unknown>,
  ctx: ExtensionContext,
  remote?: SshWorkspace | null,
  mask = redact,
  batch?: { id: string; pending: Map<string, Set<string>> },
  mode: YoloMode = 'off',
  sandbox?: string,
  approvals?: Approvals,
) {
  const paths = new Set<string>();
  const targets = new Set<string>();
  let rule = evaluatePermission(tool, input, ctx.cwd, remote, paths, targets);
  if (batch && targets.size && rule?.action !== 'block') {
    for (const active of batch.pending.values()) {
      if ([...targets].some((path) => active.has(path))) {
        return 'Blocked: another call is writing this target. Retry separately.';
      }
    }
    batch.pending.set(batch.id, targets);
  }
  if (skipEligibleApprovals(rule, tool, mode, remote, sandbox)) {
    return;
  }
  if (
    !rule &&
    paths.size &&
    (!ctx.isProjectTrusted() ||
      !(await cleanTargets(
        ctx.cwd,
        paths,
        AbortSignal.any([
          AbortSignal.timeout(5000),
          ...(ctx.signal ? [ctx.signal] : []),
        ]),
      )))
  ) {
    rule = ask('Overwrite dirty, untracked, ignored or unverifiable files.');
  }
  if (!rule) {
    return;
  }
  const remember =
    rule.action === 'ask' && approvals && remote === undefined
      ? approvalKey(tool, input, ctx.cwd, rule.reason)
      : undefined;
  if (remember && approvals?.has(remember.key)) {
    return;
  }
  if (rule.action === 'ask' && ctx.hasUI && !ctx.signal?.aborted) {
    try {
      const subject = String(shells.has(tool) ? input.command : input.path);
      // The preview would show a redacted subject, so the user could approve text they never saw.
      if (mask(subject) !== subject) {
        return 'Blocked: the command or path contains secret-like text that the approval preview would redact. No action was taken.';
      }
      const preview = reviewText(mask(subject));
      const options = {
        signal: ctx.signal,
        timeout: 60_000,
        ...changePreview(tool, input, mask),
      };
      if (remember && approvals) {
        const answer = await confirmOverlay(
          ctx,
          `Allow ${tool}?`,
          `${rule.reason}\n${preview}`,
          {
            ...options,
            answers: [
              { value: 'deny', label: 'Deny' },
              { value: 'once', label: 'Allow once' },
              { value: 'always', label: alwaysLabel(tool, mask(subject)) },
            ],
          },
        );
        if (
          (answer === 'once' || answer === 'always') &&
          !ctx.signal?.aborted
        ) {
          if (answer === 'always') {
            approvals.save(remember.key, {
              tool,
              preview: reviewText(mask(remember.subject)),
              reason: rule.reason,
            });
          }
          return;
        }
      } else if (
        (await confirmOverlay(
          ctx,
          `Allow ${remote ? 'SSH ' : ''}${tool} once?`,
          `${rule.reason}\n${preview}`,
          options,
        )) === true &&
        !ctx.signal?.aborted
      ) {
        return;
      }
      if (!ctx.signal?.aborted) {
        return 'Blocked: permission was not approved. No action was taken.';
      }
    } catch {
      return 'Blocked: approval unavailable. The operation was not run.';
    }
  }
  return `Blocked: ${rule.reason} No action was taken; use /safety for current controls and a safer narrower operation where possible.`;
}

export async function checkUserBash(
  command: string,
  ctx: ExtensionContext,
  remote?: SshWorkspace,
  mask = redact,
  mode: YoloMode = 'off',
  sandbox?: string,
) {
  if (mask(command) !== command) {
    throw new Error(
      'Blocked: sensitive shell command would enter session history.',
    );
  }
  const reason = await denial(
    'bash',
    { command },
    ctx,
    remote,
    mask,
    undefined,
    mode,
    sandbox,
  );
  if (reason) {
    throw new Error(reason);
  }
}
