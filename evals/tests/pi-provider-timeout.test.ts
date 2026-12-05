import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setInterval as ticks } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import { PiProvider } from '../src/pi-provider.ts';
import { FAKE_PI, isGone, makeSkillsRoot, tempDir, withEnv } from './helpers.ts';

const SKILLS = makeSkillsRoot(['ts-node', 'python-uv']);

describe('pi-provider timeout', () => {
  it('#14 timeout kills pi and the processes it started', async ({ signal }) => {
    const pidFile = path.join(tempDir(), 'grandchild.pid');
    const timeoutMs = 500;
    const killGraceMs = 200;
    const provider = new PiProvider({
      skillsRoot: SKILLS,
      model: 'test-model',
      piBin: FAKE_PI,
      timeoutMs,
      killGraceMs,
    });
    const kill = vi.spyOn(process, 'kill');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = withEnv({ FAKE_PI_ACTIONS: `grandchild:${pidFile};sleep:20000` }, () =>
      provider.completeChat({ user: 'x' }),
    );
    function groupTermSignals() {
      return kill.mock.calls.filter(([target, sig]) => target < 0 && sig === 'SIGTERM');
    }

    let pid = 0;
    try {
      // The PID is written after the grandchild is spawned; Node's interval stays real.
      const startup = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
      for await (const _ of ticks(10, undefined, { signal: startup })) {
        pid = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0;
        if (Number.isSafeInteger(pid) && pid > 0) {
          break;
        }
      }
      vi.advanceTimersByTime(timeoutMs - 1);

      expect(isGone(pid)).toStrictEqual(false);
      expect(groupTermSignals()).toHaveLength(0);

      vi.advanceTimersByTime(1);

      expect(groupTermSignals()).toHaveLength(1);
    } finally {
      try {
        // If a checkpoint failed, finish draining the deadline and its grace timer.
        await vi.runOnlyPendingTimersAsync();
        await vi.runOnlyPendingTimersAsync();
      } finally {
        vi.useRealTimers();
        kill.mockRestore();
      }
      await pending;
    }

    const result = await pending;

    expect(result.error).toBe('PiProvider: timed out after 1 s');
    await expect.poll(() => ({ pid, gone: isGone(pid) }), { timeout: 300 }).toStrictEqual({ pid, gone: true });
  }, 30_000);
});
