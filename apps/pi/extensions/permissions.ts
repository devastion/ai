import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../lib/completions.ts';
import {
  isSshRouted,
  sandboxMode,
  sandboxSetMode,
  sshWorkspace,
} from '../lib/events.ts';
import { denial, effectiveBash, yoloQuery } from '../lib/permissions.ts';
import type { YoloMode } from '../lib/permissions.ts';
import { installProfiles, profileNames } from '../lib/profiles.ts';
import { sessionMask } from '../lib/secrets.ts';
import { toast } from '../lib/ui/toast.ts';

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
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let pauseInterval: ReturnType<typeof setInterval> | undefined;
  let pausedUntil: number | undefined;
  let expiresAt: number | undefined;
  let fullSandbox: ReturnType<typeof sandboxMode>;
  function clearPause() {
    clearTimeout(pauseTimer);
    clearInterval(pauseInterval);
    pauseTimer = undefined;
    pauseInterval = undefined;
    pausedUntil = undefined;
  }
  function status(ctx: {
    ui: { setStatus(key: string, value: string | undefined): void };
  }) {
    const remaining =
      pausedUntil === undefined ? 0 : Math.max(0, pausedUntil - Date.now());
    const paused = remaining > 0;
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
      paused
        ? `⏸ YOLO paused · resumes in ${countdown}`
        : mode === 'off'
          ? undefined
          : mode === 'full'
            ? '⚠ YOLO full · sandbox disabled'
            : `⚠ YOLO ${mode}`,
    );
  }
  pi.events.on(yoloQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [
        pausedUntil && Date.now() < pausedUntil ? 'off' : mode,
      ]);
    }
  });
  let turnScoped = false;
  let modelPrefix: string | undefined;
  pi.on('session_start', (_event, ctx) => {
    modelPrefix = pi.getSettings().shellCommandPrefix;
    status(ctx);
  });
  pi.on('session_shutdown', (_event, ctx) => {
    clearPause();
    if (fullSandbox !== undefined) {
      pi.events.emit(sandboxSetMode, {
        mode: fullSandbox,
        ctx,
        reply: () => {},
      });
      fullSandbox = undefined;
    }
  });
  pi.registerCommand('safety', {
    description: 'Show effective permission and sandbox status',
    async handler(_args, ctx) {
      const sandbox = sandboxMode(pi.events) ?? 'unavailable';
      const ssh = isSshRouted(pi.events);
      const effectiveMode = pausedUntil && Date.now() < pausedUntil ? 'off' : mode;
      const approvals = effectiveMode === 'off' ? 'approvals required for risky operations' : effectiveMode === 'edits' ? 'workspace edit prompts skipped; shell prompts remain' : 'eligible local prompts skipped';
      const shell = ssh ? 'SSH routed; not sandboxed locally' : sandbox === 'off' ? 'Bash unsandboxed · use /sandbox workspace' : `Bash sandbox: ${sandbox}`;
      const expiry = expiresAt ? ` · YOLO expires ${new Date(expiresAt).toLocaleTimeString()}` : turnScoped ? ' · YOLO ends after this turn' : '';
      toast(ctx, `${shell}\nYOLO: ${pausedUntil && Date.now() < pausedUntil ? `paused until ${new Date(pausedUntil).toLocaleTimeString()} (${mode})` : effectiveMode} · ${approvals}${expiry}\nProject trust: ${ctx.isProjectTrusted() ? 'trusted' : 'untrusted'} · profile: tool visibility only`, sandbox === 'off' || ssh ? 'warning' : 'info');
    },
  });
  pi.registerCommand('yolo', {
    description: 'Choose a YOLO level and duration; hard denials still apply.',
    getArgumentCompletions: completeArgs((args) => {
      const valid = [
        'toggle',
        'off',
        'edits',
        'sandbox',
        'full',
        'status',
        'pause',
        'resume',
        'all',
      ];
      if (args[0] === 'all') {
        return ['on', 'off'];
      }
      if (args[0] === 'pause') {
        return args.length === 1 ? [] : ['s', 'm', 'h'];
      }
      if (args.length) {
        return [];
      }
      return valid;
    }),
    handler: async (args, ctx) => {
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
        const level = await ctx.ui.select('YOLO level', [
          'off — ask for approval',
          'edits — skip workspace edit prompts',
          'sandbox — skip local prompts, keep Bash sandboxed',
          'full — skip eligible local prompts; Bash unsandboxed',
        ]);
        if (!level) return;
        const selected = level.split(' — ')[0];
        const lifetime = await ctx.ui.select('YOLO duration', [
          'turn — until this turn ends',
          '15m — 15 minutes',
          '1h — 1 hour',
          'session — until YOLO is turned off',
        ]);
        if (!lifetime) return;
        tokens.splice(
          0,
          tokens.length,
          selected ?? 'off',
          ...(lifetime.startsWith('turn')
            ? ['turn']
            : lifetime.startsWith('session')
              ? []
              : [lifetime.split(' ')[0] ?? '']),
        );
      }
      if (tokens.length === 1 && tokens[0] === 'status') {
        toast(
          ctx,
          `YOLO mode: ${pausedUntil && Date.now() < pausedUntil ? `paused (resumes ${new Date(pausedUntil).toLocaleTimeString()}) · ${mode}` : fullSandbox !== undefined ? 'full (sandbox disabled)' : mode}${expiresAt ? ` · expires ${new Date(expiresAt).toLocaleTimeString()}` : ''}`,
          'info',
        );
        return;
      }
      const scope = tokens[0] === 'all' ? 'all' : undefined;
      let action = scope ? tokens[1] : tokens[0];
      let duration = scope ? tokens.slice(2) : tokens.slice(1);
      if (action === 'on' || action === 'toggle') {
        action = mode === 'off' ? 'sandbox' : 'off';
      }
      if (action === 'status' && tokens.length === 1) {
        toast(
          ctx,
          `YOLO mode: ${pausedUntil && Date.now() < pausedUntil ? `paused (resumes ${new Date(pausedUntil).toLocaleTimeString()}) · ${mode}` : mode}${expiresAt ? ` · expires ${new Date(expiresAt).toLocaleTimeString()}` : ''}`,
          'info',
        );
        return;
      }
      if (['off', 'edits', 'sandbox', 'full'].includes(action ?? '')) {
        if (
          duration.length > 1 ||
          (duration.length === 1 &&
            duration[0] !== 'turn' &&
            !/^\d+(?:\.\d+)?(?:s|m|h)$/u.test(duration[0] ?? ''))
        ) {
          toast(ctx, 'Use a duration such as 15m, 1h or turn.', 'error');
          return;
        }
        const timedDuration = duration[0];
        const parsedDuration =
          timedDuration && timedDuration !== 'turn'
            ? /^(\d+(?:\.\d+)?)(s|m|h)$/u.exec(timedDuration)
            : undefined;
        const durationMs = parsedDuration
          ? Number(parsedDuration[1]) *
            (parsedDuration[2] === 'h'
              ? 3_600_000
              : parsedDuration[2] === 'm'
                ? 60_000
                : 1000)
          : undefined;
        if (
          parsedDuration &&
          (!Number.isFinite(durationMs) || !durationMs || durationMs > 86_400_000)
        ) {
          toast(ctx, 'YOLO duration must be greater than zero and at most 24 hours.', 'error');
          return;
        }
        const currentSandbox = sandboxMode(pi.events);
        if (action !== 'off' && !ctx.isIdle()) {
          toast(
            ctx,
            'Wait for the current turn to finish before changing YOLO mode.',
            'warning',
          );
          return;
        }
        if (
          isSshRouted(pi.events) ||
          (action !== 'off' &&
            (!currentSandbox || currentSandbox === 'blocked'))
        ) {
          toast(
            ctx,
            'YOLO requires the local sandbox extension and cannot change SSH permissions.',
            'error',
          );
          return;
        }
        const nextMode =
          action === 'off' || action === 'edits' || action === 'sandbox' || action === 'full'
            ? action
            : 'off';
        if (
          mode === 'full' &&
          fullSandbox !== undefined &&
          nextMode !== 'full'
        ) {
          let restored = false;
          pi.events.emit(sandboxSetMode, {
            mode: fullSandbox,
            ctx,
            reply: (success: boolean) => {
              restored = success;
            },
          });
          if (!restored) {
            toast(ctx, 'Could not restore the prior sandbox mode.', 'error');
            return;
          }
          fullSandbox = undefined;
        }
        if (nextMode === 'sandbox' && currentSandbox === 'off') {
          fullSandbox = 'off';
          let enabled = false;
          pi.events.emit(sandboxSetMode, {
            mode: 'workspace',
            ctx,
            reply: (success: boolean) => {
              enabled = success;
            },
          });
          if (!enabled) {
            fullSandbox = undefined;
            toast(ctx, 'Could not enable the workspace sandbox.', 'error');
            return;
          }
        }
        if (nextMode === 'full' && currentSandbox !== 'off') {
          fullSandbox = currentSandbox;
          let disabled = false;
          pi.events.emit(sandboxSetMode, {
            mode: 'off',
            ctx,
            reply: (success: boolean) => {
              disabled = success;
            },
          });
          if (!disabled) {
            fullSandbox = undefined;
            toast(ctx, 'Could not disable the sandbox.', 'error');
            return;
          }
        }
        if (nextMode === 'off' && fullSandbox !== undefined) {
          let restored = false;
          pi.events.emit(sandboxSetMode, {
            mode: fullSandbox,
            ctx,
            reply: (success: boolean) => {
              restored = success;
            },
          });
          if (!restored) {
            toast(ctx, 'Could not restore the prior sandbox mode.', 'error');
            return;
          }
          fullSandbox = undefined;
        }
        clearPause();
        mode = nextMode;
        expiresAt = undefined;
        turnScoped = duration.length === 1 && duration[0] === 'turn';
        if (durationMs !== undefined) {
          const amount = durationMs;
          expiresAt = Date.now() + amount;
          pauseTimer = setTimeout(() => {
            expiresAt = undefined;
            if (mode === 'full' && fullSandbox !== undefined) {
              pi.events.emit(sandboxSetMode, {
                mode: fullSandbox,
                ctx,
                reply: () => {},
              });
              fullSandbox = undefined;
            } else if (mode === 'sandbox' && fullSandbox === 'off') {
              pi.events.emit(sandboxSetMode, {
                mode: 'off',
                ctx,
                reply: () => {},
              });
              fullSandbox = undefined;
            }
            mode = 'off';
            status(ctx);
          }, amount);
        }
      } else if (
        action === 'pause' &&
        duration.length === 1 &&
        /^\d+(?:\.\d+)?(?:s|m|h)$/u.test(duration[0] ?? '')
      ) {
        const parsed = /^(\d+(?:\.\d+)?)(s|m|h)$/u.exec(duration[0] ?? '');
        const amount = Number(parsed?.[1]);
        const unit =
          parsed?.[2] === 'h' ? 3_600_000 : parsed?.[2] === 'm' ? 60_000 : 1000;
        if (
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount * unit > 86_400_000
        ) {
          toast(
            ctx,
            'Pause duration must be greater than zero and at most 24 hours.',
            'error',
          );
          return;
        }
        clearPause();
        pausedUntil = Date.now() + amount * unit;
        pauseTimer = setTimeout(() => {
          clearPause();
          status(ctx);
        }, amount * unit);
        status(ctx);
        pauseInterval = setInterval(() => status(ctx), 1000);
      } else if (action === 'resume' && duration.length === 0) {
        clearPause();
      } else {
        toast(
          ctx,
          'Usage: /yolo [toggle|off|edits|sandbox|full [15m|1h|turn]|status|pause 5m|resume]',
          'error',
        );
        return;
      }
      status(ctx);
      toast(
        ctx,
        `YOLO mode ${mode}${duration.length ? ` · ${duration.join(' ')}` : ''}${mode === 'full' ? ' · Bash unsandboxed' : mode === 'sandbox' ? ' · Bash sandboxed' : ''}.`,
        'info',
      );
    },
  });
  pi.on('turn_end', (_event, ctx) => {
    if (!turnScoped) return;
    turnScoped = false;
    mode = 'off';
    if (fullSandbox !== undefined) {
      pi.events.emit(sandboxSetMode, {
        mode: fullSandbox,
        ctx,
        reply: () => {},
      });
      fullSandbox = undefined;
    }
    status(ctx);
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
    const currentMode = pausedUntil && Date.now() < pausedUntil ? 'off' : mode;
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
      currentMode,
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
