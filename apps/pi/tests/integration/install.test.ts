import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test } from 'vitest';

import { agentExportDir } from '../../lib/workspace.ts';

test('export, resource-only linking and unlinking agree on the checkout root', () => {
  const checkout = resolve(import.meta.dirname, '../../../..');
  expect(agentExportDir).toBe(join(checkout, 'dist/agent'));
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'pi-install-'));
  const app = join(root, 'apps/pi');
  const output = join(root, 'dist/agent');
  const home = join(root, 'home');
  const profile = join(home, 'selected');
  let agentDir = profile;
  const run = (script: string, ...args: Array<string>) =>
    execFileSync(
      process.execPath,
      [join(app, `scripts/${script}.ts`), ...args],
      {
        cwd: root,
        env: {
          HOME: home,
          PATH: process.env.PATH,
          PI_CODING_AGENT_DIR: agentDir,
        },
        timeout: 10_000,
        stdio: 'pipe',
      },
    );
  try {
    for (const file of [
      'scripts',
      'lib/workspace.ts',
      'instructions',
      'config',
      'package.json',
    ]) {
      cpSync(join(checkout, 'apps/pi', file), join(app, file), {
        recursive: true,
      });
    }
    symlinkSync(
      join(checkout, 'node_modules'),
      join(root, 'node_modules'),
      'dir',
    );
    run('build', '--resources-only');
    expect(existsSync(join(output, 'AGENTS.md'))).toBe(true);
    expect(existsSync(join(output, 'settings.json'))).toBe(false);
    expect(existsSync(join(root, 'apps/dist'))).toBe(false);
    writeFileSync(join(output, 'settings.json'), 'preserve');
    agentDir = output;
    expect(() => run('build')).toThrow(/overlap/);
    agentDir = app;
    const sentinel = join(app, 'AGENTS.md');
    writeFileSync(sentinel, 'source');
    expect(() => run('link', '--force', '--resources-only')).toThrow(/overlap/);
    expect(readFileSync(sentinel, 'utf8')).toBe('source');
    agentDir = profile;
    run('build', '--resources-only');
    expect(readFileSync(join(output, 'settings.json'), 'utf8')).toBe(
      'preserve',
    );
    mkdirSync(join(profile, 'extensions'), { recursive: true });
    symlinkSync(
      join(app, 'packages/code/extensions/lsp.ts'),
      join(profile, 'extensions/lsp.ts'),
    );
    const stale = join(output, 'skills/technical-writing/obsolete.md');
    writeFileSync(stale, 'old');
    for (let i = 0; i < 2; i++) {
      run('link', '--resources-only');
    }
    expect(existsSync(join(home, '.config/pi/agent'))).toBe(false);
    expect(
      existsSync(join(profile, 'skills/technical-writing/obsolete.md')),
    ).toBe(false);
    expect(realpathSync(join(profile, 'AGENTS.md'))).toBe(
      join(output, 'AGENTS.md'),
    );
    expect(realpathSync(join(profile, 'extensions/lsp.ts'))).toBe(
      join(checkout, 'domains/code/extensions/lsp.ts'),
    );
    expect(existsSync(join(profile, 'settings.json'))).toBe(false);
    const obsolete = join(profile, 'skills/technical-writing/obsolete.md');
    symlinkSync(stale, obsolete);
    expect(() => run('link', '--resources-only')).toThrow(
      /stale checkout link/,
    );
    expect(realpathSync(obsolete)).toBe(stale);
    rmSync(obsolete);
    const oldExtension = join(profile, 'extensions/retired.ts');
    symlinkSync(join(app, 'packages/code/extensions/retired.ts'), oldExtension);
    expect(() => run('link', '--resources-only')).toThrow(
      /stale checkout link/,
    );
    expect(lstatSync(oldExtension).isSymbolicLink()).toBe(true);
    rmSync(oldExtension);
    run('build');
    run('link');
    run('build');
    expect(realpathSync(join(profile, 'settings.json'))).toBe(
      join(output, 'settings.json'),
    );
    mkdirSync(join(root, '.pi'));
    symlinkSync(join(output, 'settings.json'), join(root, '.pi/settings.json'));
    expect(() => run('build')).toThrow(/live config/);
    writeFileSync(join(profile, 'foreign.md'), 'mine');
    rmSync(output, { recursive: true });
    run('link', '--resources-only', '--unlink');
    for (const name of [
      'AGENTS.md',
      'skills/technical-writing/SKILL.md',
      'extensions/lsp.ts',
    ]) {
      expect(
        lstatSync(join(profile, name), { throwIfNoEntry: false }),
      ).toBeUndefined();
    }
    expect(readFileSync(join(profile, 'foreign.md'), 'utf8')).toBe('mine');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
