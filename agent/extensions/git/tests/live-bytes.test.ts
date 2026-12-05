import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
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

type ToolResult = { isError?: boolean; result: { isError?: boolean; content: Array<{ type: string; text?: string }> } };

type ProbeResult = { command: string; transport: ToolResult; timeout?: ToolResult };

function checkDenied(result: ProbeResult): void {
  expect(result.transport.isError).toStrictEqual(true);
  expect(JSON.stringify(result.transport)).toContain('test.bytes');
  expect(result.timeout).toBeUndefined();
}

function checkAllowed(result: ProbeResult): void {
  expect(result.transport.isError).not.toStrictEqual(true);

  const frame = result.transport.result.content.map((item) => item.text ?? '').join('');

  expect(frame.length).toBeLessThanOrEqual(1373);

  const match =
    /^(?<length>0|[1-9][0-9]{0,3}):(?<data>(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/u.exec(
      frame,
    );

  expect(match).not.toBeNull();

  const bytes = Buffer.from(match?.groups?.['data'] ?? '', 'base64');

  expect(bytes).toHaveLength(Number(match?.groups?.['length']));
  expect(bytes.length).toBeLessThanOrEqual(1024);
  expect(bytes.toString('base64')).toBe(match?.groups?.['data']);
  expect(bytes).toStrictEqual(Buffer.from([0, 1, 127, 128, 255, 10, 0, 195, 40]));
  expect(result.timeout?.isError).toStrictEqual(true);
  expect(JSON.stringify(result.timeout)).toMatch(/timed? out|timeout/iu);
}

describe('real host nested binary transport', () => {
  it.skipIf(!hostAvailable).each([false, true])(
    'round trips or stops on guard denial (deny=%s)',
    (deny) => {
      const root = mkdtempSync(join(tmpdir(), 'pi-bytes-'));
      try {
        const workspace = join(root, 'workspace');
        const agentDir = join(root, 'agent');
        mkdirSync(workspace);
        mkdirSync(agentDir);
        writeFileSync(
          join(agentDir, 'guard.json'),
          JSON.stringify({
            rules: deny
              ? [{ id: 'test.bytes', kind: 'shell', action: 'deny', match: 'transport.bin', reason: 'test deny' }]
              : [],
          }),
          { flag: 'wx' },
        );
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
            join(import.meta.dirname, 'live-bytes-fixture.ts'),
            '-e',
            join(import.meta.dirname, '../../guard/index.ts'),
            '--provider',
            'bytes-probe',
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
              TEST_NODE: process.execPath,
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
        expect(run.stdout).toContain(deny ? 'test.bytes' : 'timed out');

        const result = JSON.parse(readFileSync(join(workspace, 'results.json'), 'utf8')) as {
          command: string;
          transport: ToolResult;
          timeout?: ToolResult;
        };
        const events = readFileSync(join(workspace, 'events.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map(
            (line) => JSON.parse(line) as { toolName: string; parentToolCallId?: string; input?: { command?: string } },
          );
        const bash = events.filter((event) => event.toolName === 'bash');

        expect(bash.map((event) => event.parentToolCallId)).toStrictEqual(deny ? ['outer-1'] : ['outer-1', 'outer-1']);
        expect(bash[0]?.input?.command).toBe(result.command);
        expect(result.command).toContain('transport.bin');
        expect(existsSync(join(workspace, 'transport.bin'))).toStrictEqual(false);
        expect(readdirSync(workspace).toSorted()).toStrictEqual(['events.jsonl', 'results.json']);

        if (deny) {
          checkDenied(result);
        } else {
          checkAllowed(result);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });

        expect(existsSync(root)).toStrictEqual(false);
      }
    },
    40_000,
  );
});
