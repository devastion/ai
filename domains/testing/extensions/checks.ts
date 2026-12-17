import { asRecord } from '@devastion/shared/json';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import {
  checkSummariesQuery,
  isSshRouted,
} from '../../../apps/pi/lib/events.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import { displayLabel, inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';
import { workspaceFingerprint } from '../../git/lib/git-changes.ts';

const check =
  /^(?:(?:npm|pnpm|yarn)(?: run)? (?:test|check|typecheck|lint|build|verify)(?::[\w-]+)?|(?:uv run )?pytest|(?:pnpm exec |npx )?(?:tsc|vitest|eslint|oxlint)|(?:go|cargo) (?:check|test|vet|clippy)|make (?:check|test)|git diff --check)(?:\s|$)/u;

type Start = {
  command: string;
  started: number;
  before?: string;
  generation: number;
};
type Finished = Start & {
  ended: number;
  code?: number;
  after?: string;
  failed: boolean;
};

export default function checks(pi: ExtensionAPI) {
  const pending = new Map<string, Start>();
  const recent: Array<Finished> = [];
  let generation = 0;
  function clear() {
    generation++;
    pending.clear();
    recent.length = 0;
  }
  pi.on('session_start', clear);
  pi.on('session_tree', clear);
  pi.on('session_shutdown', clear);

  function fingerprint(ctx: ExtensionContext) {
    if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
      return;
    }
    return workspaceFingerprint(ctx.cwd, AbortSignal.timeout(3000));
  }
  async function start(command: string, ctx: ExtensionContext) {
    const epoch = generation;
    if (
      !check.test(command) ||
      /[\n\r;|&`<>]|\$\(/u.test(command) ||
      !ctx.isProjectTrusted() ||
      isSshRouted(pi.events)
    ) {
      return;
    }
    const before = await fingerprint(ctx);
    if (generation === epoch) {
      return {
        before,
        generation,
        started: Date.now(),
        command: displayLabel(sessionMask(pi.events).mask(command)).slice(
          0,
          500,
        ),
      };
    }
  }
  async function finish(
    run: Start,
    ctx: ExtensionContext,
    code: unknown,
    failed: boolean,
  ) {
    const ended = Date.now();
    const after = await fingerprint(ctx);
    if (generation !== run.generation) {
      return;
    }
    recent.unshift({
      ...run,
      ended,
      code: typeof code === 'number' ? code : undefined,
      failed,
      after,
    });
    if (recent.length > 50) {
      recent.pop();
    }
  }
  pi.on('tool_call', async (event, ctx) => {
    if (event.toolName !== 'bash' || typeof event.input.command !== 'string') {
      return;
    }
    const run = await start(event.input.command.trim(), ctx);
    if (run) {
      pending.set(event.toolCallId, run);
    }
  });
  pi.on('tool_result', async (event, ctx) => {
    const run = pending.get(event.toolCallId);
    if (!run) {
      return;
    }
    pending.delete(event.toolCallId);
    await finish(
      run,
      ctx,
      asRecord(event.structuredContent)?.exit_code,
      event.isError || !!ctx.signal?.aborted,
    );
  });
  pi.on('tool_execution_end', ({ toolCallId }) => {
    pending.delete(toolCallId);
  });

  async function summaries(ctx: ExtensionContext) {
    const epoch = generation;
    const current = recent.length ? await fingerprint(ctx) : undefined;
    if (
      epoch !== generation ||
      !ctx.isProjectTrusted() ||
      isSshRouted(pi.events)
    ) {
      return [];
    }
    return recent.map(
      ({ command, started, ended, before, after, failed, code }) => {
        const status =
          failed || (code !== undefined && code !== 0)
            ? 'failed'
            : code !== 0 || !before || !after || !current
              ? 'unverified'
              : before !== after
                ? 'changed during check'
                : after !== current
                  ? 'stale'
                  : 'passed';
        return `${status} · ${new Date(started).toLocaleTimeString()}–${new Date(ended).toLocaleTimeString()} · ${ended - started} ms · exit ${code ?? '?'} · ${sessionMask(pi.events).mask(command)}`;
      },
    );
  }

  pi.on('session_start', (_event, ctx) => {
    const off = pi.events.on(checkSummariesQuery, (reply) => {
      if (typeof reply === 'function') {
        Reflect.apply(reply, undefined, [summaries(ctx)]);
      }
    });
    pi.on('session_shutdown', off);
  });

  pi.registerCommand('checks', {
    description: 'Check the freshness of recent local Bash validations',
    async handler(_args, ctx) {
      if (!ctx.hasUI || !ctx.isProjectTrusted() || isSshRouted(pi.events)) {
        if (ctx.hasUI) {
          toast(ctx, 'Checks require a trusted local project.', 'warning');
        }
        return;
      }
      const lines = await summaries(ctx);
      const text = lines.length
        ? [
            'Git-visible file metadata and index only; ignored paths excluded.',
            ...lines,
          ].join('\n')
        : 'No recognized Bash tool checks on this branch since capture began.';
      if (ctx.mode === 'tui') {
        await inspectText(ctx, 'Checks', text);
      } else {
        toast(ctx, text, 'info');
      }
    },
  });
}
