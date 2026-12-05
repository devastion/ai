import { describe, expect, it, vi } from 'vitest';

import { runIssueProcess } from '../src/issue-process.ts';

const cwd = process.cwd();
function signal(): AbortSignal {
  return new AbortController().signal;
}

describe('issue subprocess', () => {
  it('passes arguments without a shell and sanitizes the environment', async () => {
    vi.stubEnv('GIT_DIR', '/unsafe');
    vi.stubEnv('GH_HOST', 'evil.example');
    vi.stubEnv('GH_REPO', 'evil/repo');
    try {
      const output = await runIssueProcess(
        process.execPath,
        ['-e', 'console.log(JSON.stringify({arg:process.argv[1],env:process.env}))', 'literal; echo bad'],
        cwd,
        signal(),
      );
      const parsed = JSON.parse(output) as { arg: string; env: Record<string, string> };

      expect(parsed.arg).toBe('literal; echo bad');
      expect(parsed.env['GIT_DIR']).toBeUndefined();
      expect(parsed.env['GH_HOST']).toBeUndefined();
      expect(parsed.env['GH_REPO']).toBeUndefined();
      expect(parsed.env['GIT_TERMINAL_PROMPT']).toBe('0');
      expect(parsed.env['GH_PROMPT_DISABLED']).toBe('1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(['stdout', 'stderr'])('rejects excessive %s', async (stream) => {
    await expect(
      runIssueProcess(process.execPath, ['-e', `process.${stream}.write('x'.repeat(200000))`], cwd, signal()),
    ).rejects.toThrow('Issue completion process failed');
  });

  it('rejects failed and missing executables', async () => {
    await expect(runIssueProcess(process.execPath, ['-e', 'process.exit(2)'], cwd, signal())).rejects.toThrow(
      'Issue completion process failed',
    );
    await expect(runIssueProcess('/definitely/not/a/program', [], cwd, signal())).rejects.toThrow('ENOENT');
  });

  it('rejects before spawning when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(runIssueProcess('/definitely/not/a/program', [], cwd, controller.signal)).rejects.toThrow('aborted');
  });

  it('times out a process that ignores SIGTERM', async () => {
    await expect(
      runIssueProcess(
        process.execPath,
        ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'],
        cwd,
        signal(),
      ),
    ).rejects.toThrow('Issue completion process failed');
  }, 8000);

  it('cancels a running process and escalates after a grace period', async () => {
    const controller = new AbortController();
    const pending = runIssueProcess(
      process.execPath,
      ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'],
      cwd,
      controller.signal,
    );
    const timer = setTimeout(() => {
      controller.abort();
    }, 500);
    try {
      await expect(pending).rejects.toThrow('Issue completion process failed');
    } finally {
      clearTimeout(timer);
    }
  });
});
