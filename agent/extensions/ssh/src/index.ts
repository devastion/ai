import { interactiveCommand } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { completeSshArguments, runSshCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import type { LoadResult } from './config.ts';
import { SshSession } from './session.ts';
import { readHostEntries } from './sshconfig.ts';
import { answerStatusRequests } from './status.ts';
import { registerSshTools } from './tools.ts';
import { ensureControlDir, realSpawn } from './transport.ts';
import type { SpawnFn } from './transport.ts';

/*
 * Resolved VERIFY items (pi 1.7.0 types and docs, node_modules/@earendil-works/pi-coding-agent):
 * - ReadOperations: readFile, access, optional detectImageMimeType, optional createReadStream(path, {signal}).
 * - WriteOperations: writeFile(path, content: string), mkdir(dir).
 * - EditOperations: readFile, writeFile, access.
 * - BashOperations.exec(command, cwd, {onData, signal, timeout in seconds, env}) → {exitCode: number | null}.
 * - LsOperations: exists, stat → {isDirectory()}, readdir → string[]. The built-in stats every entry.
 * - FindOperations: exists, glob(pattern, cwd, {ignore, limit}) → relative or absolute paths; the built-in relativizes.
 * - pi.events: emit(channel, data) and on(channel, handler) → unsubscribe.
 * - 1.7.0's default prompt has no "Current working directory:" line: it renders `<cwd>\npath\n</cwd>`.
 *   prompt.ts rewrites that section, then a plain line, then appends the line.
 * - The built-in tools expand `~` against the local home before operations run; paths.ts HOME_MARKER carries it through.
 * - Command argument completion: items replace the whole argument prefix (docs/extensions.md example). Unverified in a live TUI.
 */

export type SshDeps = {
  readonly spawn: SpawnFn;
  readonly controlDir?: () => string;
  readonly loadConfig?: () => Promise<LoadResult>;
  readonly readHosts?: () => Promise<string[]>;
};

/** Handlers that move the session between local and remote. */
function registerLifecycle(
  pi: ExtensionAPI,
  session: SshSession,
  load: () => Promise<LoadResult>,
): void {
  const stopAnswering = answerStatusRequests(pi.events, () => session.connection?.state);

  pi.on('session_start', async (event, ctx) => {
    const loaded = await load();
    session.configure(loaded.config);
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    await session.start(event.reason, pi.getFlag('ssh'), ctx);
  });

  pi.on('session_shutdown', async (_event, ctx) => {
    stopAnswering();
    // Not persisted: the target stays the session's latest entry so a resume can offer it again.
    await session.disconnect(ctx, false);
  });

  pi.on('before_agent_start', (event) => {
    const systemPrompt = session.systemPrompt(event.systemPrompt);
    return systemPrompt === undefined ? undefined : { systemPrompt };
  });

  pi.on('user_bash', (event) => {
    const remote = session.userBash();
    if (remote !== undefined && interactiveCommand(event.command) !== undefined) {
      return {
        result: {
          output: 'Interactive commands are unavailable while SSH is connected. Disconnect first.',
          exitCode: 1,
          cancelled: false,
          truncated: false,
        },
      };
    }
    return remote;
  });
}

/** Builds the extension. Tests inject `spawn` so no real `ssh` runs. */
export function createSshExtension(deps: SshDeps): (pi: ExtensionAPI) => void {
  return (pi) => {
    const session = new SshSession(pi, {
      spawn: deps.spawn,
      controlDir: deps.controlDir ?? ensureControlDir,
    });
    const readHosts = deps.readHosts ?? readHostEntries;

    pi.registerFlag('ssh', {
      description: 'Run file and shell tools on a remote over SSH: [user@]host[:path]',
      type: 'string',
    });
    registerSshTools(pi, () => session.connection);
    registerLifecycle(pi, session, deps.loadConfig ?? loadConfig);

    pi.registerCommand('ssh', {
      description: 'SSH remote: /ssh, /ssh connect <[user@]host[:path]>, /ssh disconnect',
      getArgumentCompletions: async (prefix) => {
        const items = await completeSshArguments(prefix, readHosts);
        return items;
      },
      handler: async (args, ctx) => {
        await runSshCommand(session, args, ctx);
      },
    });
  };
}

/** Runs the file and shell tools on a remote machine over SSH. */
export default function ssh(pi: ExtensionAPI): void {
  createSshExtension({ spawn: realSpawn })(pi);
}
