import { PROCESS_STATUS_EVENT } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { psCompletions, runPs } from './commands.ts';
import type { Deps } from './deps.ts';
import { cleanOldLogs, sessionLogDir } from './files.ts';
import { Environment, GUARD_MISSING } from './follow.ts';
import { installExitGuards } from './lifecycle.ts';
import { ProcessManager } from './manager.ts';
import type { ExitInfo, Outcome } from './manager.ts';
import { ExitNotifier, realTimers } from './notifier.ts';
import type { Notice } from './notifier.ts';
import { TOOL_NAME, registerProcessTool, runAction } from './tool.ts';
import type { ProcessParamsValue } from './tool.ts';

export const STATUS_KEY = 'process';
export const EXIT_ENTRY = 'process:exit';
export const MESSAGE_TYPE = 'process';

const PREVIOUS_STOPPED = "The previous session's processes were stopped.";

/** What lives from `session_start` to `session_shutdown`. */
type Session = {
  readonly ctx: ExtensionContext;
  readonly manager: ProcessManager;
  readonly notifier: ExitNotifier;
  readonly cleanups: Array<() => void>;
  readonly note: string | undefined;
};

/** The `process` tool and `/ps`: registered at load, running from `session_start`. */
export class ProcessExtension {
  readonly #pi: ExtensionAPI;
  readonly #deps: Deps;
  readonly #env = new Environment();
  #session: Session | undefined = undefined;
  #removedForSsh = false;

  public constructor(pi: ExtensionAPI, deps: Deps) {
    this.#pi = pi;
    this.#deps = deps;
  }

  /** Registers the tool, the command and the lifecycle handlers. Call once, at load. */
  public register(): void {
    const pi = this.#pi;
    registerProcessTool(pi, async (params, signal, ctx) => {
      const outcome = await this.#execute(params, signal, ctx);
      return outcome;
    });
    pi.registerCommand('ps', {
      description: 'Background processes: /ps, /ps logs <name> [n], /ps stop <name>|all',
      getArgumentCompletions: (prefix) => psCompletions(this.#session?.manager, prefix),
      handler: async (args, ctx) => {
        const result = await runPs(args, {
          manager: this.#session?.manager,
          cwd: ctx.cwd,
          note: this.#session?.note,
        });
        ctx.ui.notify(result.text, result.level);
      },
    });
    pi.on('session_start', async (event, ctx) => {
      await this.#start(event.reason, ctx);
    });
    pi.on('session_shutdown', async () => {
      await this.#teardown();
    });
  }

  /**
   * The tool is registered inactive. Once guard answered it is switched on at `session_start`.
   * While ssh is active it is removed, and put back afterwards only when this extension removed
   * it, so a tool the user switched off stays off.
   */
  #syncAvailability(initial: boolean): void {
    if (!this.#env.guardReady) {
      return;
    }
    const active = this.#pi.getActiveTools();
    const has = active.includes(TOOL_NAME);
    if (this.#env.ssh.active) {
      if (has) {
        this.#pi.setActiveTools(active.filter((name) => name !== TOOL_NAME));
      }
      this.#removedForSsh = has || initial || this.#removedForSsh;
    } else if (initial || this.#removedForSsh) {
      this.#removedForSsh = false;
      if (!has) {
        this.#pi.setActiveTools([...active, TOOL_NAME]);
      }
    }
  }

  async #execute(
    params: ProcessParamsValue,
    signal: AbortSignal | undefined,
    ctx: ExtensionContext,
  ): Promise<Outcome> {
    const refused = this.#env.refusal();
    if (refused !== undefined) {
      return { text: refused, isError: true };
    }
    if (this.#session === undefined) {
      return { text: 'process: no session started', isError: true };
    }
    const outcome = await runAction(this.#session.manager, params, ctx.cwd, signal);
    return outcome;
  }

  #publish(session: Session): void {
    const status = session.manager.status();
    const count = status.running.length;
    session.ctx.ui.setStatus(STATUS_KEY, count > 0 ? `⚙ ${String(count)}` : undefined);
    this.#pi.events.emit(PROCESS_STATUS_EVENT, status);
  }

  #deliver(session: Session, notice: Notice): void {
    const message = { customType: MESSAGE_TYPE, content: notice.text, display: true };
    if (session.ctx.isIdle()) {
      session.ctx.ui.notify(notice.headline, 'warning');
      this.#pi.sendMessage(message, { deliverAs: 'nextTurn' });
    } else {
      this.#pi.sendMessage(message, { deliverAs: 'steer' });
    }
  }

  #exited(session: Session, info: ExitInfo): void {
    // oxlint-disable-next-line unicorn/no-null -- the entry's wire format uses null for "none"
    const none = null;
    this.#pi.appendEntry(EXIT_ENTRY, {
      name: info.name,
      code: info.code ?? none,
      signal: info.signal ?? none,
    });
    if (info.notify) {
      session.notifier.add(info);
    }
  }

  async #teardown(): Promise<void> {
    const session = this.#session;
    this.#session = undefined;
    if (session === undefined) {
      return;
    }
    for (const cleanup of session.cleanups) {
      cleanup();
    }
    session.notifier.dispose();
    await session.manager.dispose(this.#deps.shutdownGraceMs);
    session.ctx.ui.setStatus(STATUS_KEY, undefined);
  }

  async #start(reason: string, ctx: ExtensionContext): Promise<void> {
    await this.#teardown();
    this.#removedForSsh = false;
    const deps = this.#deps;
    const loaded = await deps.loadConfig();
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    await cleanOldLogs(deps.tmpDir, deps.now());
    const session = this.#createSession(reason, ctx, loaded.config);
    this.#session = session;
    session.cleanups.push(
      installExitGuards(() => {
        session.manager.killAll();
      }, deps.proc),
      ...this.#env.follow(this.#pi.events, () => {
        this.#syncAvailability(false);
      }),
    );
    if (!this.#env.guardReady) {
      ctx.ui.notify(GUARD_MISSING, 'warning');
    }
    this.#syncAvailability(true);
  }

  #createSession(reason: string, ctx: ExtensionContext, config: ProcessManager['config']): Session {
    const deps = this.#deps;
    const holder: { session: Session | undefined } = { session: undefined };
    const manager = new ProcessManager(
      config,
      {
        ...deps,
        logDir: sessionLogDir(deps.tmpDir, ctx.sessionManager.getSessionId()),
      },
      {
        onChange: () => {
          if (holder.session !== undefined) {
            this.#publish(holder.session);
          }
        },
        onExit: (info) => {
          if (holder.session !== undefined) {
            this.#exited(holder.session, info);
          }
        },
      },
    );
    const notifier = new ExitNotifier((notice) => {
      if (holder.session !== undefined) {
        this.#deliver(holder.session, notice);
      }
    }, realTimers(deps.now));
    holder.session = {
      ctx,
      manager,
      notifier,
      cleanups: [],
      note: reason === 'startup' ? undefined : PREVIOUS_STOPPED,
    };
    return holder.session;
  }
}
