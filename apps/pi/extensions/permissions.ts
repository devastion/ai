import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../lib/completions.ts';
import { isSshRouted, sandboxMode, sshWorkspace } from '../lib/events.ts';
import { denial, effectiveBash, yoloQuery } from '../lib/permissions.ts';
import type { YoloMode } from '../lib/permissions.ts';
import { installProfiles, profileNames } from '../lib/profiles.ts';
import { sessionMask } from '../lib/secrets.ts';
import { toast } from '../lib/ui/toast.ts';

export default function permissions(pi: ExtensionAPI) {
  const setProfile = installProfiles(pi);
  pi.registerCommand('profile', {
    description: 'Select a session capability profile',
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
    description: 'Cycle capability profiles',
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
          : '⚠ YOLO prompts enabled',
    );
  }
  pi.events.on(yoloQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [
        pausedUntil && Date.now() < pausedUntil ? 'off' : mode,
      ]);
    }
  });
  let modelPrefix: string | undefined;
  pi.on('session_start', (_event, ctx) => {
    modelPrefix = pi.getSettings().shellCommandPrefix;
    status(ctx);
  });
  pi.on('session_shutdown', () => {
    clearPause();
  });
  pi.registerCommand('yolo', {
    description:
      'Skip approval prompts: on, off, or pause <duration>. Hard denials still apply.',
    getArgumentCompletions: completeArgs((args) => {
      const valid = ['on', 'off', 'pause', 'all'];
      if (args[0] === 'all') {
        return ['on', 'off'];
      }
      if (args[0] === 'pause') {
        return args.length === 1 ? [] : ['s', 'm', 'h'];
      }
      if (args[0] === 'on' || args[0] === 'off') {
        return [];
      }
      return valid;
    }),
    handler: async (args, ctx) => {
      const tokens = args.trim().toLowerCase().split(/\s+/u).filter(Boolean);
      if (!args.trim()) {
        toast(
          ctx,
          `YOLO mode: ${pausedUntil && Date.now() < pausedUntil ? `paused (resumes ${new Date(pausedUntil).toLocaleTimeString()})` : mode}`,
          'info',
        );
        return;
      }
      const scope = tokens[0] === 'all' ? 'all' : undefined;
      const action = scope ? tokens[1] : tokens[0];
      const duration = scope ? tokens.slice(2) : tokens.slice(1);
      if ((action === 'on' || action === 'off') && duration.length === 0) {
        clearPause();
        // Keep the legacy `all on` spelling without implying broader permissions.
        mode = action === 'off' ? 'off' : 'prompts';
      } else if (
        action === 'pause' &&
        duration.length === 2 &&
        /^\d+(?:\.\d+)?$/u.test(duration[0] ?? '') &&
        ['s', 'm', 'h'].includes(duration[1] ?? '')
      ) {
        const amount = Number(duration[0]);
        const unit =
          duration[1] === 'h' ? 3_600_000 : duration[1] === 'm' ? 60_000 : 1000;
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
      } else {
        toast(
          ctx,
          'Usage: /yolo [on|off|all on|pause <number> <s|m|h>]',
          'error',
        );
        return;
      }
      status(ctx);
      toast(
        ctx,
        `YOLO mode ${pausedUntil ? `paused for ${duration[0]} ${duration[1]}` : mode === 'off' ? 'off' : `enabled (${mode})`}.`,
        'info',
      );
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
