import { createFakePiCore } from '@devastion/pi-lib/testing';
import { createEventBus } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';

import interactiveShell from '../../interactive-shell/src/index.ts';
import { parseConfig } from '../src/config.ts';
import { createSshExtension } from '../src/index.ts';
import { createContext, createFakeUi } from './fake-pi.ts';
import { createFakeSpawn, PROBE_OK } from './fake-ssh.ts';

describe('interactive shell and SSH', () => {
  it.each(['interactive-first', 'ssh-first'] as const)(
    'blocks interactive commands with %s dispatch',
    async (order) => {
      const events = createEventBus();
      const interactive = createFakePiCore({ events });
      const ssh = createFakePiCore({ events });
      const { spawn } = createFakeSpawn((call) => (call.script.includes('pi-ssh-cwd') ? { stdout: PROBE_OK } : {}));
      interactiveShell(interactive.api);
      createSshExtension({
        spawn,
        controlDir: () => '/tmp/pi-ssh-test',
        loadConfig: () => Promise.resolve(parseConfig({}, 'ssh.json')),
        readHosts: () => Promise.resolve([]),
      })(ssh.api);
      const ctx = createContext(createFakeUi());
      const extensions = order === 'interactive-first' ? [interactive, ssh] : [ssh, interactive];
      for (const extension of extensions) {
        await extension.emit('session_start', { type: 'session_start', reason: 'startup' }, ctx);
      }
      await ssh.command('ssh', 'connect me@devbox:/srv/app', ctx);
      async function dispatch(command: string): Promise<unknown> {
        for (const extension of extensions) {
          const result = await extension.emit('user_bash', { command, cwd: '/Users/me/proj' }, ctx);
          if (result !== undefined) {
            return result;
          }
        }
        return undefined;
      }

      await expect(dispatch('i echo hello')).resolves.toMatchObject({
        result: {
          exitCode: 1,
          output: 'Interactive commands are unavailable while SSH is connected. Disconnect first.',
        },
      });
      await expect(dispatch('vim file')).resolves.toMatchObject({ result: { exitCode: 1 } });
      await expect(dispatch('echo hello')).resolves.toHaveProperty('operations');

      await ssh.command('ssh', 'disconnect', ctx);

      await expect(dispatch('echo hello')).resolves.toBeUndefined();
    },
  );
});
