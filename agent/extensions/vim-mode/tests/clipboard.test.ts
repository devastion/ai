/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, unicorn/no-useless-undefined -- boolean results and stubs read better as plain assertions here */
import { describe, expect, it } from 'vitest';

import { createClipboard, registerFromClipboard, selectClipboardTools } from '../src/clipboard.ts';
import type { ClipboardTool } from '../src/clipboard.ts';

const NODE: ClipboardTool = { command: process.execPath, args: [] };

function nodeTools(script: string, copyScript = script): Parameters<typeof createClipboard>[0] {
  return {
    copy: { command: NODE.command, args: ['-e', copyScript] },
    paste: { command: NODE.command, args: ['-e', script] },
  };
}

describe('registerFromClipboard', () => {
  it('turns a trailing newline into a linewise register (case 32)', () => {
    expect(registerFromClipboard('line\n', { text: 'x', linewise: false })).toStrictEqual({
      text: 'line',
      linewise: true,
    });
  });

  it('keeps the internal register for empty or failed reads (case 33)', () => {
    const internal = { text: 'x', linewise: false };
    expect(registerFromClipboard('', internal)).toBe(internal);
    expect(registerFromClipboard(undefined, internal)).toBe(internal);
  });

  it('keeps the internal register when the text is the same (case 34)', () => {
    const internal = { text: 'x', linewise: true };
    expect(registerFromClipboard('x', internal)).toBe(internal);
  });

  it('uses charwise clipboard text without a trailing newline', () => {
    expect(registerFromClipboard('a b', undefined)).toStrictEqual({ text: 'a b', linewise: false });
  });
});

describe('selectClipboardTools', () => {
  it('uses pbcopy and pbpaste on macOS', () => {
    expect(selectClipboardTools('darwin', {})).toStrictEqual({
      copy: { command: 'pbcopy', args: [] },
      paste: { command: 'pbpaste', args: [] },
    });
  });

  it('uses wl-clipboard on Wayland', () => {
    expect(selectClipboardTools('linux', { WAYLAND_DISPLAY: 'wayland-0' })).toStrictEqual({
      copy: { command: 'wl-copy', args: [] },
      paste: { command: 'wl-paste', args: ['--no-newline'] },
    });
  });

  it('uses xclip on other Linux', () => {
    expect(selectClipboardTools('linux', {})).toStrictEqual({
      copy: { command: 'xclip', args: ['-selection', 'clipboard', '-i'] },
      paste: { command: 'xclip', args: ['-selection', 'clipboard', '-o'] },
    });
  });

  it('has no tool elsewhere', () => {
    expect(selectClipboardTools('win32', {})).toBeUndefined();
  });
});

describe('createClipboard', () => {
  it('reads stdout and writes stdin through a real process', async () => {
    const clipboard = createClipboard(
      nodeTools(
        String.raw`process.stdout.write('hello\n')`,
        "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>process.exit(d==='abc'?0:3))",
      ),
    );
    await expect(clipboard.read()).resolves.toBe('hello\n');
    await expect(clipboard.write('abc')).resolves.toBe(true);
    await expect(clipboard.write('nope')).resolves.toBe(false);
  });

  it('fails silently without a tool', async () => {
    const clipboard = createClipboard(undefined);
    await expect(clipboard.read()).resolves.toBeUndefined();
    await expect(clipboard.write('x')).resolves.toBe(false);
  });

  it('fails silently when the binary is missing', async () => {
    const missing = { command: 'definitely-not-a-clipboard-tool', args: [] };
    const clipboard = createClipboard({ copy: missing, paste: missing });
    await expect(clipboard.read()).resolves.toBeUndefined();
    await expect(clipboard.write('x')).resolves.toBe(false);
  });

  it('fails silently when spawn throws', async () => {
    const clipboard = createClipboard(nodeTools(''), {
      spawnFn: () => {
        throw new Error('boom');
      },
    });
    await expect(clipboard.read()).resolves.toBeUndefined();
  });

  it('fails silently on timeout', async () => {
    const clipboard = createClipboard(nodeTools('setTimeout(()=>{},10000)'), { timeoutMs: 100 });
    await expect(clipboard.read()).resolves.toBeUndefined();
    await expect(clipboard.write('x')).resolves.toBe(false);
  });

  it('fails silently when the output exceeds the limit', async () => {
    const clipboard = createClipboard(nodeTools("process.stdout.write('x'.repeat(5000))"), {
      maxBytes: 1000,
    });
    await expect(clipboard.read()).resolves.toBeUndefined();
  });

  it('fails silently on a non-zero exit', async () => {
    const clipboard = createClipboard(nodeTools('process.exit(1)'));
    await expect(clipboard.read()).resolves.toBeUndefined();
  });
});
