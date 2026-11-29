/* oxlint-disable vitest/prefer-to-be-truthy, typescript/prefer-readonly-parameter-types, vitest/no-conditional-in-test, vitest/max-expects, typescript/strict-void-return, no-unused-expressions, unicorn/no-await-expression-member -- tests build mutable fakes; fake responders branch on the attempt number */
import { describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { controlDirPath, Transport } from '../src/transport.ts';
import { createFakeSpawn, tick } from './fake-ssh.ts';
import type { Responder } from './fake-ssh.ts';

function transportFor(respond: Responder): {
  transport: Transport;
  calls: ReturnType<typeof createFakeSpawn>['calls'];
} {
  const { spawn, calls } = createFakeSpawn(respond);
  const transport = new Transport({
    host: 'me@devbox',
    target: 'me@devbox:/srv/app',
    config: { ...defaultConfig(), extraSshArgs: ['-J', 'bastion'] },
    controlDir: '/tmp/pi-ssh-1',
    spawn,
  });
  return { transport, calls };
}

describe('transport arguments', () => {
  it('passes the spec options, extra args, the host, -- and one quoted sh -c', async () => {
    const { transport, calls } = transportFor(() => ({ stdout: 'ok' }));
    await transport.run("echo 'hi'");
    const [call] = calls;
    expect(call?.command).toBe('ssh');
    const args = call?.args ?? [];
    expect(args).toStrictEqual(
      expect.arrayContaining([
        'BatchMode=yes',
        'ConnectTimeout=10',
        'ControlMaster=auto',
        'ControlPath=/tmp/pi-ssh-1/pi-ssh-%C',
        'ControlPersist=60',
        'ServerAliveInterval=15',
        'ServerAliveCountMax=3',
        '-a',
        '-x',
        '-T',
        '-J',
        'bastion',
      ]),
    );
    expect(args.join(' ')).not.toContain('StrictHostKeyChecking');
    expect(args.slice(-3)).toStrictEqual(['me@devbox', '--', String.raw`sh -c 'echo '\''hi'\'''`]);
    expect(call?.script).toBe("echo 'hi'");
    expect(args.indexOf('bastion')).toBeLessThan(args.indexOf('me@devbox'));
  });

  it('strips IPv6 brackets from the destination', () => {
    const { spawn } = createFakeSpawn(() => ({}));
    const transport = new Transport({
      host: '[::1]',
      target: '[::1]',
      config: defaultConfig(),
      controlDir: '/tmp/x',
      spawn,
    });
    expect(transport.commandArgs('true').at(-3)).toBe('::1');
  });
});

describe('transport retry', () => {
  it('retries once on exit code 255 and returns the second result', async () => {
    let attempt = 0;
    const { transport, calls } = transportFor(() => {
      attempt += 1;
      return attempt === 1 ? { code: 255, stderr: 'broken pipe' } : { stdout: 'fine' };
    });
    const result = await transport.run('true');
    expect(result.stdout.toString()).toBe('fine');
    expect(calls).toHaveLength(2);
  });

  it('throws the lost-connection error after a second 255', async () => {
    const { transport, calls } = transportFor(() => ({ code: 255, stderr: 'Connection reset\nmore' }));
    await expect(transport.run('true')).rejects.toThrow(
      'ssh: connection to me@devbox lost (Connection reset). Run /ssh connect me@devbox:/srv/app to reconnect, or /ssh disconnect to work locally.',
    );
    expect(calls).toHaveLength(2);
  });

  it('does not retry a command that already streamed output', async () => {
    const { transport, calls } = transportFor(() => ({ code: 255, stdout: 'partial' }));
    const seen: string[] = [];
    const result = await transport.run('true', { onData: (data) => seen.push(data.toString()) });
    expect(result.code).toBe(255);
    expect(seen).toStrictEqual(['partial']);
    expect(calls).toHaveLength(1);
  });

  it('returns other exit codes unchanged', async () => {
    const { transport, calls } = transportFor(() => ({ code: 3 }));
    expect((await transport.run('true')).code).toBe(3);
    expect(calls).toHaveLength(1);
  });
});

describe('transport limits', () => {
  it('kills the child and rejects with aborted', async () => {
    const { transport, calls } = transportFor(() => ({ hang: true }));
    const controller = new AbortController();
    const pending = transport.run('sleep 99', { signal: controller.signal });
    await tick();
    controller.abort();
    await expect(pending).rejects.toThrow('aborted');
    expect(calls[0]?.killed).toBe(true);
  });

  it('does not start when the signal is already aborted', async () => {
    const { transport, calls } = transportFor(() => ({}));
    await expect(transport.run('true', { signal: AbortSignal.abort() })).rejects.toThrow('aborted');
    expect(calls).toHaveLength(0);
  });

  it('kills the child on timeout', async () => {
    const { transport, calls } = transportFor(() => ({ hang: true }));
    await expect(transport.run('sleep 99', { timeoutMs: 10 })).rejects.toThrow(/timed out/u);
    expect(calls[0]?.killed).toBe(true);
  });
});

describe('transport stream and close', () => {
  it('yields stdout and retries a 255 that came before any output', async () => {
    let attempt = 0;
    const { transport, calls } = transportFor(() => {
      attempt += 1;
      return attempt === 1 ? { code: 255 } : { stdout: 'chunk' };
    });
    const chunks: string[] = [];
    for await (const chunk of transport.stream('cat x')) {
      chunks.push(Buffer.from(chunk).toString());
    }
    expect(chunks.join('')).toBe('chunk');
    expect(calls).toHaveLength(2);
  });

  it('kills the child when the consumer aborts', async () => {
    const { transport, calls } = transportFor(() => ({ hang: true }));
    const controller = new AbortController();
    const reading = (async (): Promise<void> => {
      for await (const chunk of transport.stream('cat x', { signal: controller.signal })) {
        chunk;
      }
    })();
    await tick();
    controller.abort();
    await expect(reading).rejects.toThrow('aborted');
    expect(calls[0]?.killed).toBe(true);
  });

  it('closes the master with ssh -O exit and the control path', async () => {
    const { transport, calls } = transportFor(() => ({}));
    await transport.close();
    expect(calls[0]?.args.slice(0, 2)).toStrictEqual(['-O', 'exit']);
    expect(calls[0]?.args).toContain('ControlPath=/tmp/pi-ssh-1/pi-ssh-%C');
    expect(calls[0]?.args.at(-1)).toBe('me@devbox');
  });
});

describe('controlDirPath', () => {
  it('uses the temp dir when the socket path stays short', () => {
    expect(controlDirPath('/tmp', 501)).toBe('/tmp/pi-ssh-501');
  });

  it('falls back to /tmp when the temp dir would make the socket path too long', () => {
    expect(controlDirPath(`/var/folders/${'x'.repeat(60)}/T`, 501)).toBe('/tmp/pi-ssh-501');
  });
});
