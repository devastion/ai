import { execFile } from 'node:child_process';

import { getNativeClipboard } from '@earendil-works/pi-tui';

import { cleanText } from '../../lib/text.ts';
import type { Register } from './keys.ts';

const limit = 1024 * 1024;
const unavailable = 'Local text clipboard unavailable.';

export function sourceText(value: string) {
  return cleanText(value);
}

export function plainText(value: string) {
  return sourceText(value).replaceAll('\t', '    ');
}

function command(write: boolean): [string, Array<string>] | undefined {
  if (process.platform === 'darwin') {
    return [write ? 'pbcopy' : 'pbpaste', []];
  }
  if (process.env.WAYLAND_DISPLAY) {
    return write
      ? ['wl-copy', ['-t', 'text/plain']]
      : ['wl-paste', ['--no-newline', '--type', 'text']];
  }
  if (process.env.DISPLAY) {
    return ['xclip', ['-selection', 'clipboard', write ? '-in' : '-out']];
  }
  return undefined;
}

function run([program, args]: [string, Array<string>], input?: string) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      program,
      args,
      { timeout: 1500, maxBuffer: limit },
      (error, stdout) => {
        if (error) {
          reject(new Error(error.message, { cause: error }));
        } else {
          resolve(stdout);
        }
      },
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(input);
  });
}

async function bounded<T>(promise: Promise<T>) {
  const signal = AbortSignal.timeout(1500);
  return new Promise<T>((resolve, reject) => {
    const expired = () => reject(new Error(unavailable));
    signal.addEventListener('abort', expired, { once: true });
    void promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', expired));
  });
}

export function clipboard(notify: (message: string) => void) {
  return {
    async read(): Promise<Register | undefined> {
      try {
        const local = command(false);
        const native = getNativeClipboard();
        const value = local
          ? await run(local)
          : native
            ? await bounded(native.getText())
            : undefined;
        if (
          value === undefined ||
          (value && Buffer.byteLength(value) > limit)
        ) {
          throw new Error(unavailable);
        }
        if (value) {
          const text = plainText(value);
          if (text) {
            return { shape: 'char', parts: [text] };
          }
        }
      } catch {
        notify(unavailable);
      }
      return undefined;
    },
    async write(register: Register) {
      const value =
        register.parts.join('\n') + (register.shape === 'line' ? '\n' : '');
      try {
        if (Buffer.byteLength(value) > limit) {
          throw new Error(unavailable);
        }
        const native = getNativeClipboard();
        const local = command(true);
        if (native?.setText) {
          await bounded(native.setText(value));
        } else if (local) {
          await run(local, value);
        } else {
          throw new Error(unavailable);
        }
        return true;
      } catch {
        notify(unavailable);
        return false;
      }
    },
  };
}

export type Clipboard = ReturnType<typeof clipboard>;
