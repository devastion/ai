import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { ProcessManager } from '../src/process/manager.ts';
import { RingBuffer } from '../src/process/ring-buffer.ts';

describe('RingBuffer', () => {
  it('keeps only the newest lines and numbers lines absolutely', () => {
    const buffer = new RingBuffer(3);
    buffer.push('1\n2\n3\n4\n5\n');
    expect(buffer.snapshot()).toEqual(['3', '4', '5']);
    expect(buffer.completed).toBe(5);
  });

  it('joins a line split across chunks and shows the unfinished one last', () => {
    const buffer = new RingBuffer(10);
    buffer.push('listen');
    expect(buffer.snapshot()).toEqual(['listen']);
    buffer.push('ing on 3000\r\nsecond');
    expect(buffer.snapshot()).toEqual(['listening on 3000', 'second']);
    expect(buffer.completed).toBe(1);
    buffer.flush();
    expect(buffer.completed).toBe(2);
  });

  it('returns what is new since a cursor and how much was dropped', () => {
    const buffer = new RingBuffer(3);
    buffer.push('a\nb\n');
    const first = buffer.since(0);
    expect(first).toEqual({ lines: ['a', 'b'], next: 2, dropped: 0 });
    buffer.push('c\nd\ne\nf\n');
    expect(buffer.since(first.next)).toEqual({
      lines: ['d', 'e', 'f'],
      next: 6,
      dropped: 1,
    });
    expect(buffer.since(6)).toEqual({ lines: [], next: 6, dropped: 0 });
  });

  it('cuts lines over 2000 characters', () => {
    const buffer = new RingBuffer(2);
    buffer.push(`${'x'.repeat(2500)}\n`);
    expect(buffer.snapshot()[0]).toBe(`${'x'.repeat(2000)}…`);
  });
});

describe('ProcessManager.waitFor', () => {
  const limits = { maxProcesses: 4, bufferLines: 100 };
  let manager: ProcessManager | undefined;

  function start(command: string) {
    manager = new ProcessManager(
      mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'process-test-')),
    );
    return manager.start(command, process.cwd(), limits);
  }

  afterEach(() => {
    manager?.killAll();
    manager?.removeLogs();
    manager = undefined;
  });

  it('resolves with the first matching line once it is printed', async () => {
    const proc = await start(
      'echo booting; sleep 0.2; echo "ready on :5173"; sleep 5',
    );
    const outcome = await manager!.waitFor(
      proc,
      /ready on/,
      0,
      5000,
      undefined,
    );
    expect(outcome).toEqual({
      kind: 'matched',
      line: 'ready on :5173',
      lineNumber: 2,
    });
    expect(proc.status).toBe('running');
  });

  it('matches an unfinished line', async () => {
    const proc = await start('printf "Password: "; sleep 5');
    const outcome = await manager!.waitFor(
      proc,
      /Password/,
      0,
      5000,
      undefined,
    );
    expect(outcome).toMatchObject({ kind: 'matched', line: 'Password: ' });
  });

  it('ignores lines before the cursor', async () => {
    const proc = await start(
      'echo ready; sleep 0.3; echo ready again; sleep 5',
    );
    await manager!.waitFor(proc, /ready/, 0, 5000, undefined);
    const outcome = await manager!.waitFor(proc, /ready/, 1, 5000, undefined);
    expect(outcome).toMatchObject({ kind: 'matched', line: 'ready again' });
  });

  it('reports a process that ends without a match', async () => {
    const proc = await start('echo nothing here');
    const outcome = await manager!.waitFor(proc, /ready/, 0, 5000, undefined);
    expect(outcome).toEqual({ kind: 'exited' });
  });

  it('times out and leaves the process running', async () => {
    const proc = await start('sleep 5');
    const outcome = await manager!.waitFor(proc, /ready/, 0, 100, undefined);
    expect(outcome).toEqual({ kind: 'timeout' });
    expect(proc.status).toBe('running');
  });

  it('stops waiting when the signal aborts', async () => {
    const proc = await start('sleep 5');
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const outcome = await manager!.waitFor(
      proc,
      /ready/,
      0,
      5000,
      controller.signal,
    );
    expect(outcome).toEqual({ kind: 'aborted' });
  });
});
