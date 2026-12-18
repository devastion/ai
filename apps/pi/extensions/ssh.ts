import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import type {
  BashOperations,
  ExtensionAPI,
  ReadOperations,
  ToolDefinition,
  WriteOperations,
} from '@earendil-works/pi-coding-agent';
import {
  createBashToolDefinition,
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
} from '@earendil-works/pi-coding-agent';
import type { Static, TSchema } from 'typebox';

import { sshRoutingQuery } from '../lib/events.ts';
import { checkUserBash, effectiveBash, yoloQuery } from '../lib/permissions.ts';
import type { YoloMode } from '../lib/permissions.ts';
import { maskedBash, sessionMask } from '../lib/secrets.ts';
import {
  quote,
  bufferedFileLimit,
  atomicWrite,
  remoteRevision,
  runSsh,
  fileChunks,
  capture,
  connect,
} from '../lib/ssh-transport.ts';
import type { FileRequest } from '../lib/ssh-transport.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { styles } from '../lib/ui/style.ts';

export default function sshExtension(pi: ExtensionAPI) {
  function yoloMode(): YoloMode {
    let mode: YoloMode = 'off';
    pi.events.emit(yoloQuery, (value: YoloMode) => {
      mode = value;
    });
    return mode;
  }
  pi.registerFlag('ssh', {
    type: 'string',
    description: 'SSH workspace: [user@]host[:/absolute/path]',
  });

  pi.events.on(sshRoutingQuery, (reply) => {
    if (typeof reply === 'function' && pi.getFlag('ssh') !== undefined) {
      Reflect.apply(reply, undefined, [workspace]);
    }
  });

  let userBash: BashOperations | undefined;
  let workspace: Awaited<ReturnType<typeof connect>> | undefined;
  pi.on('user_bash', async ({ command }, ctx) => {
    if (pi.getFlag('ssh') === undefined) {
      return;
    }
    if (!workspace || !userBash) {
      throw new Error('SSH workspace unavailable.');
    }
    await checkUserBash(
      effectiveBash(command, pi.getSettings().shellCommandPrefix),
      ctx,
      workspace,
      sessionMask(pi.events).mask,
      yoloMode(),
    );
    return { operations: userBash };
  });
  pi.on('before_agent_start', ({ systemPromptOptions }) => {
    if (workspace) {
      const target = JSON.stringify(
        `${workspace.destination}:${workspace.cwd}`,
      ).replaceAll('<', String.raw`\u003c`);
      systemPromptOptions.sections.ssh_workspace = `SSH workspace: ${target}. The read, write, edit, and bash tools and the user's ! commands run there. Pi context files, project discovery, and all other tools remain local. Use bash for remote inspection rather than local search tools.`;
    }
  });

  pi.on('session_start', async (_event, ctx) => {
    const flag = pi.getFlag('ssh');
    if (flag === undefined) {
      return;
    }

    const mask = (text: string) => sessionMask(pi.events).mask(text);
    const connection = connect(flag, mask).catch((error: unknown) => {
      throw new Error(
        `SSH setup failed: ${mask(error instanceof Error ? error.message : String(error))}`,
      );
    });

    function fileOperations(
      path: string,
      editing: boolean,
      signal?: AbortSignal,
    ): ReadOperations & WriteOperations & { snapshot(): Promise<void> } {
      let expected: string | undefined;
      const target = quote(path);

      const guard = `p=${target}; while [ -n "$p" ]; do [ ! -L "$p" ] || exit 1; p=\${p%/*}; done; `;
      const read = `test -f ${target} && cat ${target}`;
      async function remote(command: string, options?: FileRequest) {
        const { destination } = await connection;
        return capture(destination, guard + command, {
          ...options,
          signal,
          mask,
        });
      }
      return {
        async snapshot() {
          const bytes = await remote(
            `exec bash -c ${quote(remoteRevision)} bash ${target}`,
          );
          const revision = bytes.toString();
          if (!/^(?:absent|[a-f0-9]{64})$/u.test(revision)) {
            throw new Error('Remote file revision unavailable.');
          }
          expected = revision;
        },
        async access() {
          await remote(`test -f ${target} && test -r ${target}`);
        },
        async readFile() {
          const bytes = await remote(read, { limit: bufferedFileLimit });
          if (editing) {
            expected = createHash('sha256').update(bytes).digest('hex');
          }
          return bytes;
        },
        async *createReadStream(_path, { signal: readSignal }) {
          const { destination } = await connection;
          yield* fileChunks(destination, guard + read, {
            signal: readSignal ?? signal,
            mask,
          });
        },
        async detectImageMimeType() {
          try {
            const mime = (await remote(`file -b --mime-type ${target}`))
              .toString()
              .trim();
            switch (mime) {
              case 'image/jpeg':
              case 'image/png':
              case 'image/gif':
              case 'image/webp':
              case 'image/bmp':
                return mime;
              default:
                return null;
            }
          } catch {
            signal?.throwIfAborted();
            return null;
          }
        },
        async mkdir() {
          await remote(`mkdir -p ${quote(posix.dirname(path))}`);
        },
        async writeFile(_path, content) {
          const bytes = Buffer.byteLength(content);
          if (bytes > bufferedFileLimit) {
            throw new Error('SSH write exceeds the 32 MiB buffer limit.');
          }
          if (!expected) {
            throw new Error('Remote write has no file snapshot to verify.');
          }
          await remote(
            `exec bash -c ${quote(atomicWrite)} bash ${target} ${bytes} ${quote(expected)}`,
            {
              input: content,
            },
          );
        },
      };
    }
    userBash = maskedBash(
      {
        async exec(command, _cwd, { onData, signal, timeout }) {
          const { destination, cwd } = await connection;
          let shell = `exec bash -c ${quote(command)}`;
          if (timeout !== undefined) {
            if (
              !Number.isFinite(timeout) ||
              timeout <= 0 ||
              timeout * 1000 > 2_147_483_647
            ) {
              throw new Error('Invalid SSH timeout in seconds');
            }
            shell = `timer=$(command -v gtimeout || command -v timeout) || { echo 'Remote SSH timeouts require timeout or gtimeout' >&2; exit 125; }; exec "$timer" -v -k 2s ${timeout}s bash -c ${quote(command)}`;
          }
          const exitCode = await runSsh(
            destination,
            `CDPATH= cd ${quote(cwd)} && { ${shell}; }`,
            {
              signal,
              timeout,
              onStdout: onData,
              onStderr: onData,
            },
          );
          return { exitCode };
        },
      },
      pi.events,
    );

    function register<T extends TSchema, D, S>(
      tool: ToolDefinition<T, D, S>,
      execute = tool.execute.bind(tool),
    ) {
      pi.registerTool({
        ...tool,
        defaultActive: false,
        async execute(id, params, signal, onUpdate, toolCtx) {
          const { cwd } = await connection;
          return execute(id, params, signal, onUpdate, { ...toolCtx, cwd });
        },
      });
    }

    function registerFileTool<T extends TSchema, D, S>(
      create: (
        cwd: string,
        options?: { operations: ReadOperations & WriteOperations },
      ) => ToolDefinition<T, D, S>,
      getPath: (params: Static<T>) => string,
    ) {
      const definition = create(ctx.cwd);
      register(definition, async (id, params, signal, onUpdate, toolCtx) => {
        const path = posix.resolve(toolCtx.cwd, getPath(params));
        const operations = fileOperations(
          path,
          definition.name === 'edit',
          signal,
        );
        if (definition.name === 'write') {
          await operations.snapshot();
        }
        const tool = create(toolCtx.cwd, { operations });
        return tool.execute(id, { ...params, path }, signal, onUpdate, toolCtx);
      });
    }

    registerFileTool(createReadToolDefinition, (params) => params.path);
    registerFileTool(createWriteToolDefinition, (params) => params.path);
    registerFileTool(createEditToolDefinition, (params) => params.path);
    register(
      createBashToolDefinition(ctx.cwd, {
        operations: userBash,
        exposeSessionEnvironment: false,
      }),
    );
    workspace = await connection;
    if (ctx.mode === 'tui' && ctx.hasUI) {
      const label = displayLabel(`${workspace.destination}:${workspace.cwd}`);
      ctx.ui.setStatus('ssh', styles(ctx.ui.theme).accent(`SSH: ${label}`));
    }
  });
}
