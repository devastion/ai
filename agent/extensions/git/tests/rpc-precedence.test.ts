import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('real host RPC command precedence', () => {
  it('executes a registered command before its input hook, even with images', () => {
    const root = mkdtempSync(join(tmpdir(), 'git-rpc-precedence-'));
    try {
      const agentDir = join(root, 'agent');
      mkdirSync(agentDir);
      const fixture = join(root, 'probe.mjs');
      writeFileSync(
        fixture,
        `export default function(pi) {
        pi.registerCommand('ci', { description: 'probe', handler: async (args, ctx) => {
          ctx.ui.notify('COMMAND:' + args, 'info');
        }});
        pi.on('input', (_event, ctx) => { ctx.ui.notify('INPUT', 'info'); return { action: 'handled' }; });
      }`,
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
          fixture,
          '--mode',
          'rpc',
        ],
        {
          cwd: root,
          env: { PATH: process.env['PATH'], HOME: root, TMPDIR: root, PI_CODING_AGENT_DIR: agentDir },
          input: `${JSON.stringify({ id: 'list', type: 'get_commands' })}\n${JSON.stringify({ id: 'prompt', type: 'prompt', message: '/ci example', images: [{ type: 'image', data: 'AA==', mimeType: 'image/png' }] })}\n`,
          encoding: 'utf8',
          timeout: 30_000,
        },
      );
      if (run.error) {
        throw run.error;
      }
      if (run.status !== 0) {
        throw new Error(`Host exited ${run.status}: ${run.stderr}`);
      }
      const events = run.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);

      expect(JSON.stringify(events)).toContain('"name":"ci"');
      expect(JSON.stringify(events)).toContain('COMMAND:example');
      expect(JSON.stringify(events)).not.toContain('"message":"INPUT"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 40_000);
});
