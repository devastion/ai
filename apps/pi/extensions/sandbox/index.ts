import type {
  BashOperations,
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { createBashToolDefinition } from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../../lib/completions.ts';
import {
  isSshRouted,
  sandboxChanged,
  sandboxQuery,
  sandboxSetMode,
} from '../../lib/events.ts';
import type { SandboxState } from '../../lib/events.ts';
import {
  checkUserBash,
  effectiveBash,
  yoloQuery,
} from '../../lib/permissions.ts';
import type { YoloMode } from '../../lib/permissions.ts';
import { maskedBash, sessionMask } from '../../lib/secrets.ts';
import { toast } from '../../lib/ui/toast.ts';
import { sandboxOperations } from './operations.ts';
import { modes, parseMode } from './policy.ts';

const usage = `Usage: /sandbox [status|doctor|${modes.join('|')}]`;

const reloadKey = Symbol.for('devastion.pi.sandbox.reload');
const registry: typeof globalThis & {
  [reloadKey]?: WeakMap<object, SandboxState>;
} = globalThis;
const reloads = (registry[reloadKey] ??= new WeakMap<object, SandboxState>());

export default function sandbox(pi: ExtensionAPI) {
  let mode: SandboxState = 'blocked';
  let backend: BashOperations | undefined;
  let owner: string | undefined;
  const shutdown = new AbortController();
  pi.registerFlag('sandbox', {
    type: 'string',
    default: 'workspace',
    description:
      'Local Bash sandbox: workspace (default), readonly, strict or off',
  });
  pi.events.on(sandboxQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, [mode]);
    }
  });
  pi.events.on(sandboxSetMode, (data) => {
    if (!data || typeof data !== 'object') {
      return;
    }
    // Same-process bus payload; the emitter owns its shape.
    const {
      mode: next,
      ctx,
      reply,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    } = data as {
      mode: unknown;
      ctx: ExtensionContext;
      reply: (success: boolean) => void;
    };
    if (
      !isSshRouted(pi.events) &&
      (next === 'workspace' ||
        next === 'readonly' ||
        next === 'strict' ||
        next === 'off')
    ) {
      if (mode === next) {
        reply(true);
        return;
      }
      mode = next;
      status(ctx);
      pi.events.emit(sandboxChanged, next);
      reply(true);
    } else {
      reply(false);
    }
  });

  function bashSource() {
    return pi.getAllTools().find(({ name }) => name === 'bash')?.sourceInfo;
  }
  function ownsBash() {
    const source = bashSource();
    return (
      owner !== undefined &&
      source?.source !== 'builtin' &&
      source?.path === owner
    );
  }
  function status(ctx: ExtensionContext) {
    const text = isSshRouted(pi.events)
      ? 'SSH: not sandboxed'
      : mode === 'off'
        ? '⚠ Bash unsandboxed · /safety'
        : `Bash: ${mode}`;
    ctx.ui.setStatus('sandbox', text);
    return text;
  }
  pi.on('session_start', ({ reason }, ctx) => {
    const previous =
      reason === 'reload' ? reloads.get(ctx.sessionManager) : undefined;
    reloads.delete(ctx.sessionManager);
    mode = previous ?? parseMode(pi.getFlag('sandbox')) ?? 'blocked';
    if (!isSshRouted(pi.events)) {
      const { shellPath, shellCommandPrefix } = pi.getSettings();
      backend = maskedBash(
        sandboxOperations(
          () => {
            if (mode === 'blocked') {
              throw new Error(`Invalid sandbox mode. ${usage}`);
            }
            return mode;
          },
          shellPath,
          shutdown.signal,
        ),
        pi.events,
      );
      if (bashSource()?.source === 'builtin') {
        pi.registerTool({
          ...createBashToolDefinition(ctx.cwd, {
            commandPrefix: shellCommandPrefix,
            operations: backend,
          }),
          defaultActive: false,
        });
        owner = bashSource()?.path;
      }
    }
    status(ctx);
    if (mode === 'blocked') {
      toast(ctx, `Invalid --sandbox value. ${usage}`, 'error');
    }
  });
  pi.on('session_shutdown', ({ reason }, ctx) => {
    if (reason === 'reload') {
      reloads.set(ctx.sessionManager, mode);
    }
    shutdown.abort();
  });
  pi.on('tool_call', ({ toolName }) => {
    if (mode === 'off') {
      return;
    }
    if (
      toolName === 'powershell' ||
      (toolName === 'bash' && !isSshRouted(pi.events) && !ownsBash())
    ) {
      return {
        block: true,
        reason: 'Blocked: this shell is not using the sandbox backend.',
      };
    }
  });
  pi.on('user_bash', async ({ command }, ctx) => {
    if (isSshRouted(pi.events)) {
      return;
    }
    if (!backend) {
      throw new Error('Sandbox not initialized.');
    }
    let yolo: YoloMode = 'off';
    pi.events.emit(yoloQuery, (value: YoloMode) => {
      yolo = value;
    });
    await checkUserBash(
      effectiveBash(command, pi.getSettings().shellCommandPrefix),
      ctx,
      undefined,
      sessionMask(pi.events).mask,
      yolo,
      mode,
    );
    return { operations: backend };
  });
  pi.registerCommand('sandbox', {
    description: 'Inspect or change the local Bash sandbox for this session',
    getArgumentCompletions: completeArgs(['status', 'doctor', ...modes]),
    async handler(args, ctx) {
      const action = args.trim();
      if (isSshRouted(pi.events)) {
        toast(ctx, status(ctx), 'warning');
        return;
      }
      if (action && action !== 'status' && action !== 'doctor') {
        const next = parseMode(action);
        if (!next || !ctx.hasUI) {
          toast(ctx, usage, 'warning');
          return;
        }
        if (!ctx.isIdle()) {
          toast(
            ctx,
            'Wait for the current turn to finish before changing sandbox mode.',
            'warning',
          );
          return;
        }
        if (mode !== next) {
          mode = next;
          pi.events.emit(sandboxChanged, next);
        }
      }
      const label = status(ctx);
      if (!backend || mode === 'blocked' || mode === 'off') {
        toast(ctx, label, 'warning');
        return;
      }
      const platform = process.platform === 'darwin' ? 'sandbox-exec' : 'bwrap';
      let report = `${label} · ${platform} · network denied · private home`;
      if (!ownsBash()) {
        report += '\nModel Bash unavailable or blocked.';
      }
      if (action === 'doctor') {
        if (!ownsBash()) {
          report +=
            '\nFAIL: model Bash unavailable or not using the sandbox backend.';
          toast(ctx, report, 'error');
          return;
        }
        try {
          const { exitCode } = await backend.exec(
            'test -d "$HOME" && test -w "$TMPDIR"',
            ctx.cwd,
            {
              timeout: 5,
              onData() {},
            },
          );
          if (exitCode !== 0) {
            throw new Error();
          }
          report +=
            '\nPASS: sandboxed shell startup, private home, and writable scratch directory.';
        } catch {
          toast(
            ctx,
            `${report}\nFAIL: sandbox backend could not run the startup check. Verify ${platform} is installed and the project directory is accessible; run /sandbox off only if you accept unsandboxed execution.`,
            'error',
          );
          return;
        }
      }
      toast(ctx, report);
    },
  });
}
