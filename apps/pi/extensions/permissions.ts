import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../lib/completions.ts';
import {
  isSshRouted,
  sandboxChanged,
  sandboxMode,
  sandboxSetMode,
  sshWorkspace,
} from '../lib/events.ts';
import type { SandboxState } from '../lib/events.ts';
import {
  denial,
  effectiveBash,
  hasPermissionRule,
  yoloQuery,
} from '../lib/permissions.ts';
import type { ApprovalEntry, YoloMode } from '../lib/permissions.ts';
import { installProfiles, profileNames } from '../lib/profiles.ts';
import { sessionMask } from '../lib/secrets.ts';
import { middle } from '../lib/ui/layout.ts';
import { toast } from '../lib/ui/toast.ts';
import { parseMode } from './sandbox/policy.ts';

export default function permissions(pi: ExtensionAPI) {
  const setProfile = installProfiles(pi);
  pi.registerCommand('profile', {
    description: 'Select a session tool visibility profile',
    getArgumentCompletions: (prefix) =>
      profileNames
        .filter((name) => name.startsWith(prefix.trim()))
        .map((value) => ({ value, label: value })),
    async handler(args, ctx) {
      if (!args.trim()) {
        toast(ctx, `Profiles: ${profileNames.join(', ')}`, 'info');
        return;
      }
      setProfile(args.trim(), ctx);
    },
  });
  pi.registerShortcut('alt+p', {
    description: 'Cycle tool visibility profiles',
    handler(ctx) {
      const entry = ctx.sessionManager
        .getBranch()
        .findLast(
          (item) =>
            item.type === 'custom' && item.customType === 'package-profile',
        );
      const current =
        entry?.type === 'custom' && typeof entry.data === 'string'
          ? entry.data
          : 'full';
      const next =
        profileNames[(profileNames.indexOf(current) + 1) % profileNames.length];
      if (next) {
        setProfile(next, ctx);
      }
    },
  });

  let mode: YoloMode = 'off';
  let turnScoped = false;
  let expiresAt: number | undefined;
  let pausedUntil: number | undefined;
  let restoreSandbox: SandboxState | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let pauseInterval: ReturnType<typeof setInterval> | undefined;
  let current: ExtensionContext | undefined;
  // In memory only and cleared with the session; approvals never outlive it.
  const approved = new Map<string, ApprovalEntry>();
  // Set while this extension changes the sandbox, so its own change events
  // are not mistaken for an outside change that invalidates the grant.
  let changing = false;

  const clock = (at: number) => new Date(at).toLocaleTimeString();

  function setSandbox(ctx: ExtensionContext, next: SandboxState) {
    let ok = false;
    changing = true;
    try {
      pi.events.emit(sandboxSetMode, {
        mode: next,
        ctx,
        reply: (success: boolean) => {
          ok = success;
        },
      });
    } finally {
      changing = false;
    }
    return ok;
  }
  function restore(ctx = current) {
    if (restoreSandbox === undefined || !ctx) {
      return true;
    }
    if (!setSandbox(ctx, restoreSandbox)) {
      return false;
    }
    restoreSandbox = undefined;
    return true;
  }
  function clearPause() {
    clearTimeout(pauseTimer);
    clearInterval(pauseInterval);
    pauseTimer = undefined;
    pauseInterval = undefined;
    pausedUntil = undefined;
  }
  function drop() {
    clearTimeout(expiryTimer);
    expiryTimer = undefined;
    expiresAt = undefined;
    turnScoped = false;
    mode = 'off';
  }
  function revoke(ctx = current) {
    drop();
    restore(ctx);
  }
  // The deadline is checked on every read, so a lost timer cannot extend a grant.
  function effectiveNow(): YoloMode {
    if (expiresAt !== undefined && Date.now() >= expiresAt) {
      revoke();
    }
    if (pausedUntil !== undefined && Date.now() >= pausedUntil) {
      clearPause();
    }
    return pausedUntil === undefined ? mode : 'off';
  }
  function status(ctx: ExtensionContext) {
    const remaining =
      pausedUntil === undefined ? 0 : Math.max(0, pausedUntil - Date.now());
    const countdown = (
      remaining >= 3_600_000
        ? [
            Math.floor(remaining / 3_600_000),
            Math.floor((remaining % 3_600_000) / 60_000),
            Math.ceil((remaining % 60_000) / 1000),
          ]
        : [
            Math.floor(remaining / 60_000),
            Math.ceil((remaining % 60_000) / 1000),
          ]
    )
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
    ctx.ui.setStatus(
      'yolo',
      remaining > 0
        ? `⏸ Approvals paused · resumes in ${countdown}`
        : mode === 'off'
          ? undefined
          : mode === 'full'
            ? '⚠ YOLO full · sandbox disabled'
            : mode === 'all'
              ? '⚠ Approve all'
              : `⚠ YOLO ${mode}`,
    );
  }
  function describe() {
    const sandbox = sandboxMode(pi.events) ?? 'unavailable';
    const ssh = isSshRouted(pi.events);
    const effective = effectiveNow();
    const policy =
      effective === 'off'
        ? 'risky actions ask first'
        : effective === 'edits'
          ? 'eligible workspace edit prompts skipped'
          : 'eligible local prompts skipped';
    const lifetime =
      expiresAt === undefined
        ? turnScoped
          ? ' · ends after this turn'
          : mode === 'off'
            ? ''
            : ' · until turned off'
        : ` · expires ${clock(expiresAt)}`;
    const paused =
      pausedUntil === undefined ? '' : ` · paused until ${clock(pausedUntil)}`;
    const unruled = pi
      .getActiveTools()
      .filter(
        (name) =>
          !hasPermissionRule(name) &&
          pi.getAllTools().find((tool) => tool.name === name)?.annotations
            ?.readOnlyHint !== true,
      );
    return {
      warn: ssh || sandbox === 'off',
      text: [
        ssh
          ? 'Execution: SSH · not isolated by the local Bash sandbox'
          : `Local Bash sandbox: ${sandbox} (local Bash only, not file tools)`,
        `Approvals: ${mode === 'off' ? 'ask' : mode}${paused}${lifetime} · ${policy}`,
        `Project trust: ${current?.isProjectTrusted() ? 'trusted' : 'untrusted'} · profile: tool visibility only`,
        ssh
          ? 'YOLO is unavailable for SSH. Hard denials remain.'
          : 'Hard denials remain at every level.',
        approved.size
          ? [
              `Always allowed (this session): ${approved.size}`,
              ...[...approved.values()].map(
                ({ tool, preview, reason }) =>
                  `  ${tool} ${middle(preview, 80)} · ${reason}`,
              ),
            ].join('\n')
          : '',
        unruled.length
          ? `No approval rule (own confirmation only): ${unruled.slice(0, 8).join(', ')}${unruled.length > 8 ? `, +${unruled.length - 8} more` : ''}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
  function parseDuration(value: string | undefined) {
    if (value === undefined) {
      return { ms: undefined, turn: false };
    }
    if (value === 'turn') {
      return { ms: undefined, turn: true };
    }
    const match = /^(\d+(?:\.\d+)?)(s|m|h)$/u.exec(value);
    const ms = match
      ? Number(match[1]) *
        (match[2] === 'h' ? 3_600_000 : match[2] === 'm' ? 60_000 : 1000)
      : Number.NaN;
    return Number.isFinite(ms) && ms > 0 && ms <= 86_400_000
      ? { ms, turn: false }
      : undefined;
  }
  // Applies one grant and its sandbox side effect as a unit; on failure the
  // previous sandbox is restored first, so nothing half-applies.
  function grant(
    ctx: ExtensionContext,
    level: YoloMode,
    lifetime?: string,
    sandbox?: SandboxState,
  ) {
    const duration = parseDuration(lifetime);
    if (!duration) {
      toast(
        ctx,
        'Use a duration of 1s to 24h, such as 15m, 1h or turn.',
        'error',
      );
      return;
    }
    if (isSshRouted(pi.events)) {
      toast(ctx, 'YOLO is unavailable for SSH workspaces.', 'error');
      return;
    }
    if (level !== 'off' && !ctx.isIdle()) {
      toast(
        ctx,
        'Wait for the current turn to finish before changing approvals.',
        'warning',
      );
      return;
    }
    if (!restore(ctx)) {
      toast(ctx, 'Could not restore the prior sandbox mode.', 'error');
      return;
    }
    const before = sandboxMode(pi.events);
    if (!before) {
      toast(ctx, 'Approval changes require the sandbox extension.', 'error');
      return;
    }
    const target: SandboxState | undefined =
      sandbox ??
      (level === 'sandbox' && before === 'off'
        ? 'workspace'
        : level === 'full'
          ? 'off'
          : undefined);
    const effectiveSandbox = target ?? before;
    if (
      level === 'sandbox' &&
      (effectiveSandbox === 'off' || effectiveSandbox === 'blocked')
    ) {
      toast(ctx, 'Sandbox approvals need an active Bash sandbox.', 'error');
      return;
    }
    if (target !== undefined && target !== before) {
      if (!setSandbox(ctx, target)) {
        toast(ctx, 'Could not change the Bash sandbox.', 'error');
        return;
      }
      // A sandbox chosen explicitly is a lasting setting; only implied changes revert.
      restoreSandbox = sandbox === undefined ? before : undefined;
    }
    drop();
    clearPause();
    if (level !== 'off') {
      mode = level;
      turnScoped = duration.turn;
      if (duration.ms !== undefined) {
        const ms = duration.ms;
        expiresAt = Date.now() + ms;
        expiryTimer = setTimeout(() => {
          revoke();
          status(ctx);
        }, ms);
      }
    }
    status(ctx);
    const { text } = describe();
    toast(ctx, text, level === 'full' ? 'warning' : 'info');
  }

  pi.events.on(yoloQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [effectiveNow(), expiresAt]);
    }
  });
  pi.events.on(sandboxChanged, (next) => {
    if (changing) {
      return;
    }
    restoreSandbox = undefined;
    const lost =
      (mode === 'sandbox' && (next === 'off' || next === 'blocked')) ||
      (mode === 'full' && next !== 'off');
    if (lost) {
      revoke();
      if (current) {
        status(current);
        toast(
          current,
          'Approvals reset: the Bash sandbox changed and no longer matches the grant.',
          'warning',
        );
      }
    }
  });

  // Set by a parent session for its subagents: `level@epochMs`. The deadline is
  // mandatory so a child cannot outlive the parent's grant.
  pi.registerFlag('approvals', {
    type: 'string',
    description: 'Internal: inherited approval level, as level@deadline',
  });
  let modelPrefix: string | undefined;
  pi.on('session_start', (_event, ctx) => {
    current = ctx;
    approved.clear();
    const inherited = /^(edits|sandbox|all)@(\d+)$/u.exec(
      String(pi.getFlag('approvals') ?? ''),
    );
    if (inherited && Number(inherited[2]) > Date.now()) {
      mode =
        inherited[1] === 'edits' || inherited[1] === 'sandbox'
          ? inherited[1]
          : 'all';
      expiresAt = Number(inherited[2]);
    }
    modelPrefix = pi.getSettings().shellCommandPrefix;
    status(ctx);
  });
  pi.on('session_shutdown', (_event, ctx) => {
    current = ctx;
    approved.clear();
    clearPause();
    revoke(ctx);
  });
  pi.on('turn_end', (_event, ctx) => {
    if (!turnScoped) {
      return;
    }
    revoke(ctx);
    status(ctx);
  });

  async function menu(ctx: ExtensionCommandContext) {
    const pick = await ctx.ui.select(`Safety\n${describe().text}`, [
      'Ask — approve risky actions individually',
      'Approve all — skip eligible local prompts, keep the current sandbox',
      'Custom — choose sandbox, approval level and duration',
    ]);
    if (!pick) {
      return;
    }
    async function duration() {
      const choice = await ctx.ui.select('Duration', [
        'turn — until this turn ends',
        '15m — 15 minutes',
        '1h — 1 hour',
        'session — until turned off',
      ]);
      return choice === undefined
        ? undefined
        : {
            value: choice.startsWith('session')
              ? undefined
              : choice.split(' ')[0],
          };
    }
    if (pick.startsWith('Ask')) {
      grant(ctx, 'off');
    } else if (pick.startsWith('Approve all')) {
      const chosen = await duration();
      if (chosen) {
        grant(ctx, 'all', chosen.value);
      }
    } else {
      const sandbox = await ctx.ui.select('Bash sandbox', [
        'keep — leave the sandbox as it is',
        'workspace — project writes except protected paths',
        'readonly — project mounted read-only',
        'strict — restricted executables and writes',
        'off — no OS-level isolation',
      ]);
      if (!sandbox) {
        return;
      }
      const level = await ctx.ui.select('Approval level', [
        'ask — approve risky actions individually',
        'edits — skip eligible workspace edit prompts',
        'sandbox — skip eligible local prompts; needs an active sandbox',
        'all — skip eligible local prompts',
        'full — skip eligible local prompts and disable the sandbox',
      ]);
      if (!level) {
        return;
      }
      const name = level.split(' — ')[0];
      const approvals: YoloMode =
        name === 'edits' ||
        name === 'sandbox' ||
        name === 'all' ||
        name === 'full'
          ? name
          : 'off';
      const chosen =
        approvals === 'off' ? { value: undefined } : await duration();
      if (chosen) {
        grant(ctx, approvals, chosen.value, parseMode(sandbox.split(' — ')[0]));
      }
    }
  }

  const safetyUsage = 'Usage: /safety [status|ask|all [15m|1h|turn]|forget]';
  pi.registerCommand('safety', {
    description:
      'Show or change approvals and the Bash sandbox: ask, all [15m|1h|turn], status',
    getArgumentCompletions: completeArgs((args) =>
      args.length === 0
        ? ['status', 'ask', 'all', 'forget']
        : args[0] === 'all' && args.length === 1
          ? ['turn', '15m', '1h']
          : [],
    ),
    async handler(args, ctx) {
      current = ctx;
      const [action, value, extra] = args
        .trim()
        .toLowerCase()
        .split(/\s+/u)
        .filter(Boolean);
      if (extra !== undefined) {
        toast(ctx, safetyUsage, 'error');
      } else if (action === 'forget' && value === undefined) {
        const count = approved.size;
        approved.clear();
        toast(ctx, `Cleared ${count} approvals.`, 'info');
      } else if (action === 'ask' && value === undefined) {
        grant(ctx, 'off');
      } else if (action === 'all') {
        grant(ctx, 'all', value);
      } else if (action === undefined && ctx.hasUI) {
        await menu(ctx);
      } else if (action === undefined || (action === 'status' && !value)) {
        const { text, warn } = describe();
        toast(ctx, text, warn ? 'warning' : 'info');
      } else {
        toast(ctx, safetyUsage, 'error');
      }
    },
  });

  pi.registerCommand('yolo', {
    description: 'Choose a YOLO level and duration; hard denials still apply.',
    getArgumentCompletions: completeArgs((args) => {
      if (args[0] === 'pause') {
        return args.length === 1 ? [] : ['s', 'm', 'h'];
      }
      return args.length
        ? []
        : [
            'toggle',
            'off',
            'edits',
            'sandbox',
            'all',
            'full',
            'status',
            'pause',
            'resume',
          ];
    }),
    handler: async (args, ctx) => {
      current = ctx;
      const tokens = args.trim().toLowerCase().split(/\s+/u).filter(Boolean);
      if (!tokens.length) {
        if (!ctx.hasUI) {
          toast(
            ctx,
            'The YOLO selector requires an interactive session.',
            'error',
          );
          return;
        }
        await menu(ctx);
        return;
      }
      // `all on|off` is the legacy spelling of the sandbox level.
      if (tokens[0] === 'all' && (tokens[1] === 'on' || tokens[1] === 'off')) {
        tokens.splice(0, 2, tokens[1] === 'on' ? 'sandbox' : 'off');
      }
      let [action] = tokens;
      const rest = tokens.slice(1);
      if (action === 'toggle') {
        action = effectiveNow() === 'off' ? 'sandbox' : 'off';
      } else if (action === 'on') {
        action = 'sandbox';
      }
      if (action === 'status' && !rest.length) {
        const { text, warn } = describe();
        toast(ctx, text, warn ? 'warning' : 'info');
      } else if (
        (action === 'off' ||
          action === 'edits' ||
          action === 'sandbox' ||
          action === 'all' ||
          action === 'full') &&
        rest.length <= 1
      ) {
        grant(ctx, action, rest[0]);
      } else if (action === 'pause' && rest.length === 1) {
        const parsed = parseDuration(rest[0]);
        if (!parsed?.ms) {
          toast(ctx, 'Pause for 1s to 24h, such as 5m.', 'error');
          return;
        }
        clearPause();
        pausedUntil = Date.now() + parsed.ms;
        pauseTimer = setTimeout(() => {
          clearPause();
          status(ctx);
        }, parsed.ms);
        pauseInterval = setInterval(() => status(ctx), 1000);
        status(ctx);
      } else if (action === 'resume' && !rest.length) {
        clearPause();
        effectiveNow();
        status(ctx);
      } else {
        toast(
          ctx,
          'Usage: /yolo [toggle|off|edits|sandbox|all|full [15m|1h|turn]|status|pause 5m|resume]',
          'error',
        );
      }
    },
  });

  const pending = new Map<string, Set<string>>();
  pi.on('tool_execution_end', ({ toolCallId }) => {
    pending.delete(toolCallId);
  });
  pi.on('session_shutdown', () => pending.clear());
  pi.on('tool_call', async ({ toolName, input, toolCallId }, ctx) => {
    const remote = ['read', 'write', 'edit', 'bash'].includes(toolName)
      ? sshWorkspace(pi.events)
      : undefined;
    if (
      (toolName === 'bash' || toolName === 'powershell') &&
      remote === undefined &&
      !sandboxMode(pi.events)
    ) {
      return {
        block: true,
        reason: 'Local shell blocked: sandbox extension not loaded.',
      };
    }
    const reason = await denial(
      toolName,
      toolName === 'bash' &&
        remote === undefined &&
        typeof input.command === 'string'
        ? { ...input, command: effectiveBash(input.command, modelPrefix) }
        : input,
      ctx,
      remote,
      sessionMask(pi.events).mask,
      { id: toolCallId, pending },
      effectiveNow(),
      sandboxMode(pi.events),
      {
        has: (key) => approved.has(key),
        save: (key, entry) => {
          approved.set(key, entry);
        },
      },
    );
    if (reason) {
      return { block: true, reason };
    }
  });

  pi.on('user_bash', () => {
    if (!isSshRouted(pi.events) && !sandboxMode(pi.events)) {
      throw new Error('Local shell blocked: sandbox extension not loaded.');
    }
  });
}
