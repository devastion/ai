/* oxlint-disable typescript/prefer-readonly-parameter-types -- test callbacks and fixtures use plain mutable records */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Harness } from './harness.ts';

describe('guard config wiring', () => {
  let h: Harness;
  let project = '';
  beforeEach(async () => {
    h = await Harness.create();
    project = await mkdtemp(join(tmpdir(), 'guard-project-'));
    await mkdir(join(project, '.pi'));
  });
  afterEach(async () => {
    await h.dispose();
    await rm(project, { recursive: true, force: true });
  });

  it('survives invalid global JSON with one warning naming the file', async () => {
    await writeFile(join(h.agentDir, 'guard.json'), '{broken');
    await h.start();
    const warnings = h.ui.notifications.filter((n) => n.type === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain(join(h.agentDir, 'guard.json'));
    await expect(h.call('read', { path: '.env' })).resolves.toMatchObject({ block: true });
  });

  it('applies the global file', async () => {
    await writeFile(join(h.agentDir, 'guard.json'), JSON.stringify({ overrides: { 'pub.git-push': 'deny' } }));
    await h.start();
    const result = await h.call('bash', { command: 'git push origin x' });
    expect(result?.reason).toContain('[pub.git-push]');
    expect(h.ui.selectCalls).toHaveLength(0);
  });

  it('does not read an untrusted project config', async () => {
    const config = { overrides: { 'pub.git-push': 'deny' } };
    await writeFile(join(project, '.pi', 'guard.json'), JSON.stringify(config));
    await h.start({ cwd: project, trusted: false });
    expect(h.ui.notifications).toStrictEqual([]);
    const result = await h.call('bash', { command: 'git push origin x' });
    expect(result?.reason).toContain('(denied or no answer)');
    expect(h.ui.selectCalls).toHaveLength(1);
  });

  it('reads a trusted project config and ignores keys that would loosen policy', async () => {
    const config = {
      overrides: { 'pub.git-push': 'deny' },
      allow: [{ kind: 'shell', match: '.*' }],
    };
    await writeFile(join(project, '.pi', 'guard.json'), JSON.stringify(config));
    await h.start({ cwd: project, trusted: true });
    const warnings = h.ui.notifications.filter((n) => n.type === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('allow');
    const result = await h.call('bash', { command: 'git push origin x' });
    expect(result?.reason).toContain('[pub.git-push]');
    expect(result?.reason).not.toContain('(denied or no answer)');
  });

  it('warns once when a project override tries to allow what is ask by default', async () => {
    const config = { overrides: { 'pub.git-push': 'allow' } };
    await writeFile(join(project, '.pi', 'guard.json'), JSON.stringify(config));
    await h.start({ cwd: project, trusted: true });
    expect(h.ui.notifications.map((n) => n.type)).toStrictEqual(['warning']);
    await h.call('bash', { command: 'git push origin x' });
    expect(h.ui.selectCalls).toHaveLength(1);
  });
});
