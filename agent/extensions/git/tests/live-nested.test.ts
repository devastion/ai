import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const hostAvailable = (process.env['PATH'] ?? '').split(':').some((dir) => {
  try {
    accessSync(join(dir, 'pi-bolt'), constants.X_OK);
    return true;
  } catch {
    return false;
  }
});

describe('real host nested tool enforcement', () => {
  it.skipIf(!hostAvailable)(
    'enforces readonly on a nested bash write in a real session',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'pi-nested-readonly-'));
      try {
        const workspace = join(root, 'workspace');
        const agentDir = join(root, 'agent');
        mkdirSync(workspace);
        mkdirSync(agentDir);
        writeFileSync(join(agentDir, 'readonly.json'), JSON.stringify({ allowTools: ['nested_probe'] }));
        const run = spawnSync(
          'pi-bolt',
          [
            '--offline',
            '--no-session',
            '--no-extensions',
            '--no-mcp',
            '--no-skills',
            '--no-prompt-templates',
            '--no-themes',
            '--no-context-files',
            '--no-approve',
            '-e',
            join(import.meta.dirname, 'live-nested-fixture.ts'),
            '-e',
            join(import.meta.dirname, '../../readonly/index.ts'),
            '--plan',
            '--provider',
            'nested-probe',
            '--model',
            'fake',
            '--mode',
            'json',
            '-p',
            'run probe',
          ],
          {
            cwd: workspace,
            env: {
              PATH: process.env['PATH'],
              HOME: root,
              TMPDIR: root,
              PI_CODING_AGENT_DIR: agentDir,
              GIT_CONFIG_NOSYSTEM: '1',
              GIT_CONFIG_GLOBAL: '/dev/null',
              GIT_TERMINAL_PROMPT: '0',
              NESTED_READONLY_TEST: '1',
            },
            encoding: 'utf8',
            timeout: 30_000,
          },
        );
        if (run.error) {
          throw run.error;
        }

        expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
        expect(run.stdout).toContain('FINISHED');
        expect(existsSync(join(workspace, 'readonly-sentinel'))).toBe(false);

        const result = JSON.parse(readFileSync(join(workspace, 'results.json'), 'utf8')) as {
          allowed: { isError?: boolean };
          denied: { isError?: boolean };
        };

        expect(result.allowed.isError).not.toBe(true);
        expect(result.denied.isError).toBe(true);
        expect(JSON.stringify(result.denied)).toContain("isn't on the read-only list");

        const events = readFileSync(join(workspace, 'events.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as { name: string; id: string; parent?: string });
        const outer = events.find((event) => event.name === 'nested_probe');

        expect(outer?.id).toBe('outer-1');
        expect(events.filter((event) => event.name === 'bash').map((event) => event.parent)).toStrictEqual([
          outer?.id,
          outer?.id,
        ]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    40_000,
  );

  it.skipIf(!hostAvailable)(
    'enforces guard on real nested tool calls (requires pi-bolt on PATH)',
    () => {
      const root = mkdtempSync(join(tmpdir(), 'pi-nested-'));
      try {
        const workspace = join(root, 'workspace');
        const agentDir = join(root, 'agent');
        mkdirSync(workspace);
        mkdirSync(agentDir);
        writeFileSync(
          join(agentDir, 'guard.json'),
          JSON.stringify({
            rules: [
              { id: 'test.sentinel', kind: 'shell', action: 'deny', match: 'DENIED_SENTINEL', reason: 'test deny' },
            ],
          }),
        );
        const env = {
          PATH: process.env['PATH'],
          HOME: root,
          TMPDIR: root,
          PI_CODING_AGENT_DIR: agentDir,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_TERMINAL_PROMPT: '0',
        };
        const run = spawnSync(
          'pi-bolt',
          [
            '--offline',
            '--no-session',
            '--no-extensions',
            '--no-mcp',
            '--no-skills',
            '--no-prompt-templates',
            '--no-themes',
            '--no-context-files',
            '--no-approve',
            '-e',
            join(import.meta.dirname, 'live-nested-fixture.ts'),
            '-e',
            join(import.meta.dirname, '../../guard/index.ts'),
            '--provider',
            'nested-probe',
            '--model',
            'fake',
            '--mode',
            'json',
            '-p',
            'run probe',
          ],
          { cwd: workspace, env, encoding: 'utf8', timeout: 30_000 },
        );
        if (run.error) {
          throw run.error;
        }

        expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
        expect(run.stdout).toContain('FINISHED');
        expect(readFileSync(join(workspace, 'allowed-sentinel'), 'utf8')).toBe('allowed\n');
        expect(existsSync(join(workspace, 'denied-sentinel'))).toBe(false);

        const result = JSON.parse(readFileSync(join(workspace, 'results.json'), 'utf8')) as {
          allowed: { isError?: boolean };
          denied: { isError?: boolean };
        };

        expect(result.allowed.isError).not.toBe(true);
        expect(result.denied.isError).toBe(true);
        expect(JSON.stringify(result.denied)).toContain('test.sentinel');

        const events = readFileSync(join(workspace, 'events.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as { name: string; id: string; parent?: string });
        const outer = events.find((event) => event.name === 'nested_probe');

        expect(outer?.id).toBe('outer-1');
        expect(events.filter((event) => event.name === 'bash').map((event) => event.parent)).toStrictEqual([
          'outer-1',
          'outer-1',
        ]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    40_000,
  );
});
