import { spawn } from 'node:child_process';
import type {
  BashOperations,
  EditOperations,
  ReadOperations,
  WriteOperations,
} from '@earendil-works/pi-coding-agent';
import { remotePath, shellQuote } from './target.ts';

const SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];
const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export interface Remote {
  host: string;
  cwd: string;
  localCwd: string;
}

function sshArgs(host: string, command: string): Array<string> {
  return [...SSH_OPTIONS, host, command];
}

export function sshExec(
  host: string,
  command: string,
  input?: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', sshArgs(host, command), {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out: Array<Buffer> = [];
    const err: Array<Buffer> = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(out));
      } else {
        reject(
          new Error(
            `ssh ${host} failed (${String(code)}): ${Buffer.concat(err).toString().trim()}`,
          ),
        );
      }
    });
    child.stdin.end(input);
  });
}

function onRemote(remote: Remote, path: string): string {
  return shellQuote(remotePath(remote.localCwd, remote.cwd, path));
}

export function readOperations(remote: Remote): ReadOperations {
  return {
    readFile: (path) => sshExec(remote.host, `cat ${onRemote(remote, path)}`),
    access: async (path) => {
      await sshExec(remote.host, `test -r ${onRemote(remote, path)}`);
    },
    detectImageMimeType: async (path) => {
      const type = await sshExec(
        remote.host,
        `file --mime-type -b ${onRemote(remote, path)}`,
      ).then(
        (out) => out.toString().trim(),
        () => '',
      );
      return IMAGE_TYPES.has(type) ? type : null;
    },
  };
}

export function writeOperations(remote: Remote): WriteOperations {
  return {
    writeFile: async (path, content) => {
      await sshExec(remote.host, `cat > ${onRemote(remote, path)}`, content);
    },
    mkdir: async (dir) => {
      await sshExec(remote.host, `mkdir -p ${onRemote(remote, dir)}`);
    },
  };
}

export function editOperations(remote: Remote): EditOperations {
  const read = readOperations(remote);
  return {
    readFile: read.readFile,
    writeFile: writeOperations(remote).writeFile,
    access: async (path) => {
      const target = onRemote(remote, path);
      await sshExec(remote.host, `test -r ${target} && test -w ${target}`);
    },
  };
}

export function bashOperations(remote: Remote): BashOperations {
  return {
    exec: (command, cwd, { onData, signal, timeout }) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          'ssh',
          sshArgs(remote.host, `cd ${onRemote(remote, cwd)} && ${command}`),
          { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let timedOut = false;
        const timer =
          timeout === undefined
            ? undefined
            : setTimeout(() => {
                timedOut = true;
                child.kill();
              }, timeout * 1000);
        const abort = (): void => {
          child.kill();
        };
        signal?.addEventListener('abort', abort, { once: true });
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          if (signal?.aborted === true) {
            reject(new Error('aborted'));
          } else if (timedOut) {
            reject(new Error(`timeout:${String(timeout)}`));
          } else {
            resolve({ exitCode: code });
          }
        });
      }),
  };
}
