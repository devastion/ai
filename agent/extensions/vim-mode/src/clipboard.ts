/* oxlint-disable promise/avoid-new, require-await, unicorn/no-useless-undefined -- child process handles and option bags with callbacks are mutable platform types */
import { spawn } from 'node:child_process';

export type ClipboardTool = {
  readonly command: string;
  readonly args: readonly string[];
};

export type ClipboardTools = {
  readonly copy: ClipboardTool;
  readonly paste: ClipboardTool;
};

/**
 * A register's text. A linewise register holds whole lines: `text` has no trailing newline and
 * the paste code adds the line break.
 */
export type Register = {
  readonly text: string;
  readonly linewise: boolean;
};

/** The subset of `node:child_process` `spawn` that this module uses. */
export type ClipboardChild = {
  readonly stdin: {
    on: (event: 'error', listener: () => void) => unknown;
    end: (data?: string) => unknown;
  } | null;
  readonly stdout: { on: (event: 'data', listener: (chunk: Buffer) => void) => unknown } | null;
  on: ((event: 'error', listener: () => void) => unknown) &
    ((event: 'close', listener: (code: number | null) => void) => unknown);
  kill: () => unknown;
};

export type SpawnFn = (command: string, args: readonly string[]) => ClipboardChild;

export const CLIPBOARD_TIMEOUT_MS = 1000;
// oxlint-disable-next-line no-magic-numbers -- 4 MiB
export const CLIPBOARD_MAX_BYTES = 4 * 1024 * 1024;

/** `undefined` when the platform has no supported clipboard tool. Pick once, not per call. */
export function selectClipboardTools(
  platform: string,
  env: Readonly<Record<string, string | undefined>>,
): ClipboardTools | undefined {
  if (platform === 'darwin') {
    return { copy: { command: 'pbcopy', args: [] }, paste: { command: 'pbpaste', args: [] } };
  }
  if (platform !== 'linux') {
    return undefined;
  }
  const wayland = env['WAYLAND_DISPLAY'];
  if (wayland !== undefined && wayland !== '') {
    return {
      copy: { command: 'wl-copy', args: [] },
      paste: { command: 'wl-paste', args: ['--no-newline'] },
    };
  }
  return {
    copy: { command: 'xclip', args: ['-selection', 'clipboard', '-i'] },
    paste: { command: 'xclip', args: ['-selection', 'clipboard', '-o'] },
  };
}

function defaultSpawn(command: string, args: readonly string[]): ClipboardChild {
  return spawn(command, [...args], { stdio: ['pipe', 'pipe', 'ignore'], shell: false });
}

type RunOptions = {
  readonly input?: string;
  readonly spawnFn: SpawnFn;
  readonly timeoutMs: number;
  readonly maxBytes: number;
};

/** Resolves the stdout, or `undefined` on spawn failure, non-zero exit, timeout or overflow. */
async function run(tool: ClipboardTool, options: RunOptions): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined = undefined;
    let child: ClipboardChild | undefined = undefined;
    function finish(value: string | undefined): void {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }
    function abort(): void {
      try {
        child?.kill();
      } catch {
        // The process is already gone.
      }
      finish(undefined);
    }
    try {
      child = options.spawnFn(tool.command, tool.args);
    } catch {
      finish(undefined);
      return;
    }
    timer = setTimeout(abort, options.timeoutMs);
    const chunks: Buffer[] = [];
    let size = 0;
    child.on('error', () => {
      finish(undefined);
    });
    child.stdin?.on('error', () => undefined);
    child.stdout?.on('data', (chunk) => {
      size += chunk.length;
      if (size > options.maxBytes) {
        abort();
        return;
      }
      chunks.push(chunk);
    });
    child.on('close', (code) => {
      finish(code === 0 ? Buffer.concat(chunks).toString('utf8') : undefined);
    });
    child.stdin?.end(options.input);
  });
}

export type Clipboard = {
  /** `undefined` when the clipboard is unavailable, empty or failed. */
  read: () => Promise<string | undefined>;
  /** `false` on any failure. */
  write: (text: string) => Promise<boolean>;
};

export type ClipboardOptions = {
  readonly spawnFn?: SpawnFn;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
};

/** Every failure is silent: the register then works from the internal copy alone. */
export function createClipboard(
  tools: ClipboardTools | undefined,
  options: ClipboardOptions = {},
): Clipboard {
  const base = {
    spawnFn: options.spawnFn ?? defaultSpawn,
    timeoutMs: options.timeoutMs ?? CLIPBOARD_TIMEOUT_MS,
    maxBytes: options.maxBytes ?? CLIPBOARD_MAX_BYTES,
  };
  return {
    read: async () => (tools ? run(tools.paste, base) : undefined),
    write: async (text) => {
      if (!tools) {
        return false;
      }
      return (await run(tools.copy, { ...base, input: text })) !== undefined;
    },
  };
}

/**
 * The register to paste from. Empty, failed or identical-to-internal clipboard text keeps the
 * internal register. A trailing newline means whole lines, as in Vim.
 */
export function registerFromClipboard(
  clip: string | undefined,
  internal: Register | undefined,
): Register | undefined {
  if (clip === undefined || clip === '' || clip === internal?.text) {
    return internal;
  }
  return clip.endsWith('\n')
    ? { text: clip.replace(/\n+$/u, ''), linewise: true }
    : { text: clip, linewise: false };
}
