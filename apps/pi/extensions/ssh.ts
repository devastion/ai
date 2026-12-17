import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { constants as osConstants } from 'node:os';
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
import { checkUserBash, yoloQuery } from '../lib/permissions.ts';
import type { YoloMode } from '../lib/permissions.ts';
import { maskedBash, sessionMask } from '../lib/secrets.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { styles } from '../lib/ui/style.ts';

function quote(value: string) {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

function parseTarget(value: unknown) {
  if (typeof value !== 'string' || /[\p{Cc}]/u.test(value)) {
    throw new Error('Expected --ssh [user@]host[:/absolute/path]');
  }
  const separator = value.indexOf(':/');
  const target = separator < 0 ? value : value.slice(0, separator);
  const path = separator < 0 ? undefined : value.slice(separator + 1);
  const [, user, host] =
    /^(?:([\w.][\w.-]*)@)?([\w.][\w.-]*|\[[0-9a-f:]+\])$/i.exec(target) ?? [];
  if (!host) {
    throw new Error('Expected --ssh [user@]host[:/absolute/path]');
  }
  if (host.startsWith('[') && isIP(host.slice(1, -1)) !== 6) {
    throw new Error('Invalid IPv6 SSH host');
  }
  const destination = host.startsWith('[') ? host.slice(1, -1) : host;
  return { destination: user ? `${user}@${destination}` : destination, path };
}

const fileTimeout = 30_000;
const bufferedFileLimit = 32 * 1024 * 1024;
const diagnosticLimit = 8192;
const uncertain =
  '\nSSH disconnected; the remote command may still be running.\n';
const atomicWrite = `set -eu
target=$1
check_target() {
  if [[ -L $target || ( -e $target && ( ! -f $target || ! -w $target ) ) ]]; then
    printf '%s\\n' 'Destination must be a writable regular file or a new file' >&2
    exit 1
  fi
}
check_target
tmp=$(mktemp "$2")
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
if [[ -f $target ]]; then cp -p -- "$target" "$tmp"; fi
cat > "$tmp"
received=$(wc -c < "$tmp")
if [[ $received -ne $3 ]]; then
  printf '%s\\n' 'Incomplete SSH upload; the destination was not replaced' >&2
  exit 1
fi
check_target
if [[ -n $4 ]]; then
  if command -v sha256sum >/dev/null 2>&1; then
    checksum=(sha256sum)
  elif command -v shasum >/dev/null 2>&1; then
    checksum=(shasum -a 256)
  else
    printf '%s\\n' 'Remote SSH edits require sha256sum or shasum' >&2
    exit 1
  fi
  if [[ ! -f $target ]] || ! actual=$("\${checksum[@]}" < "$target") || [[ \${actual%% *} != "$4" ]]; then
    printf '%s\\n' 'Remote file changed or could not be verified; the edit was not written. Read it again before retrying.' >&2
    exit 1
  fi
fi
mv -f -- "$tmp" "$target"`;

function sshChild(destination: string, command: string) {
  return spawn('ssh', [
    '-T',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    'ConnectTimeout=10',
    '--',
    destination,
    command,
  ]);
}

interface SshOptions {
  timeout?: number | undefined;
  signal?: AbortSignal | undefined;
  onStdout: (data: Buffer) => void;
  onStderr: (data: Buffer) => void;
}

async function runSsh(
  destination: string,
  command: string,
  options: SshOptions,
) {
  const { signal, timeout, onStdout, onStderr } = options;
  if (signal?.aborted) {
    throw new Error('aborted');
  }
  return new Promise<number>((resolve, reject) => {
    const child = sshChild(destination, command);
    const stop = () => child.kill('SIGKILL');
    let timedOut = false;
    const timer =
      timeout === undefined
        ? undefined
        : setTimeout(
            () => {
              timedOut = true;
              stop();
            },
            Math.min(timeout * 1000 + 15_000, 2_147_483_647),
          );
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.stdin.on('error', () => {});
    child.once('error', reject);
    child.once('close', (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      if (timedOut || signal?.aborted || code === 255) {
        onStderr(Buffer.from(uncertain));
      }
      if (timedOut) {
        reject(new Error(`timeout:${timeout}`));
      } else if (signal?.aborted) {
        reject(new Error('aborted'));
      } else {
        resolve(
          code ?? (exitSignal ? 128 + osConstants.signals[exitSignal] : 1),
        );
      }
    });
    child.stdin.end();
  });
}

interface FileRequest {
  signal?: AbortSignal | undefined;
  input?: string | Buffer;
  timeout?: number;
  limit?: number;
  mask?: (text: string) => string;
}

async function* fileChunks(
  destination: string,
  command: string,
  { signal, input, timeout = fileTimeout, mask }: FileRequest = {},
): AsyncGenerator<Buffer> {
  signal?.throwIfAborted();
  const deadline = AbortSignal.timeout(timeout);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const child = sshChild(destination, command);
  const abort = () => child.kill('SIGKILL');
  stop.addEventListener('abort', abort, { once: true });
  let failure: Error | undefined;
  const closed = new Promise<number | null>((resolve) => {
    child.once('close', resolve);
  });
  child.once('error', (error) => {
    failure = error;
  });
  child.stdin.on('error', (error) => {
    if (input !== undefined) {
      failure ??= error;
    }
  });
  const stderr = Buffer.alloc(diagnosticLimit);
  let stderrBytes = 0;
  child.stderr.on('data', (data: Buffer) => {
    stderrBytes += data.copy(stderr, stderrBytes);
  });
  child.stdin.end(input);
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      stop.throwIfAborted();
      yield chunk;
    }
    const code = await closed;
    stop.throwIfAborted();
    if (code !== 0) {
      const detail =
        stderrBytes < diagnosticLimit
          ? mask?.(stderr.toString('utf8', 0, stderrBytes).trim())
          : undefined;
      throw (
        failure ??
        new Error(
          `SSH command failed (${code ?? 'no exit status'})${detail ? `: ${detail}` : ''}`,
        )
      );
    }
    if (failure) {
      throw failure;
    }
  } catch (error) {
    if (deadline.aborted && !signal?.aborted) {
      throw new Error(
        'SSH file operation timed out; remote completion is unconfirmed.',
        {
          cause: error,
        },
      );
    }
    throw error;
  } finally {
    stop.removeEventListener('abort', abort);
    if (child.exitCode === null && child.signalCode === null) {
      abort();
    }
    await closed;
  }
}

async function capture(
  destination: string,
  command: string,
  options: FileRequest = {},
) {
  const chunks: Array<Buffer> = [];
  let bytes = 0;
  const limit = options.limit ?? diagnosticLimit;
  for await (const chunk of fileChunks(destination, command, options)) {
    bytes += chunk.length;
    if (bytes > limit) {
      throw new Error(
        `SSH output exceeded ${limit} bytes. Read a smaller range or use remote bash.`,
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

async function connect(value: unknown, mask: (text: string) => string) {
  const { destination, path } = parseTarget(value);
  const command = `${path ? `CDPATH= cd ${quote(path)} && ` : ''}printf '%s\\0' "$HOME" && pwd -P`;
  const [home, cwd, extra] = (
    await capture(destination, command, { timeout: 15_000, mask })
  )
    .toString()
    .replace(/\n$/, '')
    .split('\0');
  if (!cwd?.startsWith('/') || !home?.startsWith('/') || extra !== undefined) {
    throw new Error('SSH did not report an absolute workspace path');
  }
  return { destination, cwd, home };
}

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
      command,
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
    ): ReadOperations & WriteOperations {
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
          if (editing && !expected) {
            throw new Error('Remote edit has no file snapshot to verify.');
          }
          const template = quote(
            posix.join(posix.dirname(path), '.pi-ssh-XXXXXXXX'),
          );
          await remote(
            `exec bash -c ${quote(atomicWrite)} bash ${target} ${template} ${bytes} ${quote(expected ?? '')}`,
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
      register(definition, (id, params, signal, onUpdate, toolCtx) => {
        const path = posix.resolve(toolCtx.cwd, getPath(params));
        const tool = create(toolCtx.cwd, {
          operations: fileOperations(path, definition.name === 'edit', signal),
        });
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
