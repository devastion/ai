import { spawn } from 'node:child_process';
import { isIP } from 'node:net';
import { constants as osConstants } from 'node:os';

export function quote(value: string) {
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
export const bufferedFileLimit = 32 * 1024 * 1024;
const diagnosticLimit = 8192;
const uncertain =
  '\nSSH disconnected; the remote command may still be running.\n';
export const remoteRevision = `set -eu
target=$1
if [[ -L $target ]]; then exit 1; fi
if [[ ! -e $target ]]; then printf absent; exit 0; fi
if [[ ! -f $target ]]; then exit 1; fi
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum < "$target")
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 < "$target")
else
  printf '%s\\n' 'Remote writes require sha256sum or shasum' >&2
  exit 1
fi
printf '%s' "\${actual%% *}"`;

export const atomicWrite = `set -eu
target=$1
check_target() {
  if [[ -L $target || ( -e $target && ( ! -f $target || ! -w $target ) ) ]]; then
    printf '%s\\n' 'Destination must be a writable regular file or a new file' >&2
    exit 1
  fi
}
check_target
lock=$target.pi-write-lock
umask 077
if ! mkdir -m 700 -- "$lock"; then
  printf '%s\\n' 'Cannot lock remote destination. Check for an active or interrupted write.' >&2
  exit 1
fi
tmp=$lock/upload
trap 'rm -f -- "$tmp"; rmdir -- "$lock"' EXIT
trap 'exit 1' HUP INT TERM
if [[ -f $target ]]; then cp -p -- "$target" "$tmp"; fi
cat > "$tmp"
received=$(wc -c < "$tmp")
if [[ $received -ne $2 ]]; then
  printf '%s\\n' 'Incomplete SSH upload; the destination was not replaced' >&2
  exit 1
fi
check_target
actual=$(bash -c ${quote(remoteRevision)} bash "$target")
if [[ -z $3 || $actual != "$3" ]]; then
  printf '%s\\n' 'Remote file changed. Read it again before retrying.' >&2
  exit 1
fi
if [[ $actual == absent ]]; then
  ln -- "$tmp" "$target"
else
  mv -f -- "$tmp" "$target"
fi`;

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

export async function runSsh(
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

export interface FileRequest {
  signal?: AbortSignal | undefined;
  input?: string | Buffer;
  timeout?: number;
  limit?: number;
  mask?: (text: string) => string;
}

export async function* fileChunks(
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

export async function capture(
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

export async function connect(value: unknown, mask: (text: string) => string) {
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
