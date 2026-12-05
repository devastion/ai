import { describe, expect, it, vi } from 'vitest';

import { titleSafe } from '../src/titlemap.ts';
import { startBridgeServer, TOKEN } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';

describe('terminal title sanitizing', () => {
  it('replaces C0, DEL and C1 control characters and keeps other text', () => {
    expect(titleSafe('a\u001B]0;evil\u0007b\u007Fc\u009Bd\ne\u00A0π')).toStrictEqual('a ]0;evil b c d e\u00A0π');
  });

  it('never writes an escape sequence from the directory name to the title', async () => {
    const server = await startBridgeServer();
    const fake = createFakePi({
      loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }),
      context: { cwd: '/work/x\u001B]0;pwned\u0007y' },
    });
    try {
      await fake.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(fake.titles).toHaveLength(1);
      });

      expect(fake.titles).toStrictEqual(['π x ]0;pwned y ○ ‹7f48›']);
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await server.close();
    }
  });
});
