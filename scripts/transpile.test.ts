import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import {
  access,
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { transpile } from './transpile.ts';

vi.mock(import('node:fs/promises'), async (importOriginal) => {
  const fs = await importOriginal();
  // Vitest collapses overloaded functions to their last signature; the mock delegates every call.
  const mockedLstat = vi.fn<typeof lstat>(fs.lstat) as typeof lstat;
  return { ...fs, copyFile: vi.fn<typeof copyFile>(fs.copyFile), lstat: mockedLstat };
});

const SCRIPT = join(import.meta.dirname, 'transpile.ts');
const MANIFEST = '.transpile-manifest.json';
const SKILLS = 'skills';

async function runCli(...args: string[]): Promise<void> {
  await execa(process.execPath, [SCRIPT, ...args]);
}

async function tree(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true });
  return entries.toSorted();
}

describe('transpile CLI', () => {
  let scratch: string;
  let output: string;

  beforeEach(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'transpile-test-'));
    output = join(scratch, 'config');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.mocked(lstat).mockReset();
    const fs = await vi.importActual<{ lstat: typeof lstat }>('node:fs/promises');
    vi.mocked(lstat).mockImplementation(fs.lstat);
    await rm(scratch, { recursive: true, force: true });
  });

  it('generates a clean authoring tree and leaves an identical repeat unchanged', async () => {
    await runCli(output);
    const before = await tree(output);

    expect(before).toStrictEqual(
      expect.arrayContaining([
        'settings.json',
        'mcp.json',
        'AGENTS.md',
        'agents',
        'prompts',
        'skills/ops/log-analysis/SKILL.md',
        'skills/ops/log-analysis/scripts/summarize-log.test.ts',
        'skills/ops/log-analysis/evals/evals.json',
        MANIFEST,
      ]),
    );

    const mcpConfig: unknown = JSON.parse(await readFile(join(output, 'mcp.json'), 'utf8'));

    expect(mcpConfig).toStrictEqual({
      $schema: 'https://pi.dev/schemas/mcp.schema.json',
      mcpServers: {
        context7: {
          type: 'http',
          url: 'https://mcp.context7.com/mcp',
          exposure: 'codemode',
          description: 'Search current library documentation and code examples.',
        },
      },
    });

    const generatedSettings: unknown = JSON.parse(await readFile(join(output, 'settings.json'), 'utf8'));

    expect(generatedSettings).not.toHaveProperty('extensions', expect.arrayContaining(['-builtin:mcp']));
    expect(generatedSettings).toHaveProperty('packages');

    expect(JSON.stringify(generatedSettings)).not.toContain('@upstash/context7-pi');

    const manifest = join(output, MANIFEST);
    const beforeStat = await stat(manifest);
    const contents = await readFile(manifest, 'utf8');

    await transpile(output);

    await expect(tree(output)).resolves.toStrictEqual(before);
    await expect(readFile(manifest, 'utf8')).resolves.toBe(contents);

    const afterStat = await stat(manifest);

    expect(afterStat.ino).toBe(beforeStat.ino);
  });

  it('refuses divergent generated content even with a matching manifest and refreshes to a new path', async () => {
    await transpile(output);
    const generated = join(output, 'AGENTS.md');
    const manifest = join(output, MANIFEST);
    const original = await readFile(generated, 'utf8');
    const edited = `${original}\nLocal changes.\n`;
    const hash = createHash('sha256').update(edited).digest('hex');
    await writeFile(generated, edited);
    const forged = JSON.stringify({ 'AGENTS.md': hash });
    await writeFile(manifest, forged);

    await expect(transpile(output)).rejects.toThrow(/Output conflict: AGENTS\.md/u);
    await expect(transpile(output, undefined, { fresh: true })).rejects.toMatchObject({ code: 'EEXIST' });

    const refresh = join(scratch, 'review-before-use');
    await runCli('--fresh', refresh);

    await expect(readFile(join(refresh, 'AGENTS.md'), 'utf8')).resolves.toBe(original);
    await expect(readFile(generated, 'utf8')).resolves.toBe(edited);
    await expect(readFile(manifest, 'utf8')).resolves.toBe(forged);
  });

  it('leaves unmanaged files and locally modified settings alone', async () => {
    await transpile(output);
    const unmanaged = join(output, SKILLS, 'personal.md');
    const settings = join(output, 'settings.json');
    await writeFile(unmanaged, 'authored resource\n');
    await writeFile(settings, '{"local":true}\n');
    await transpile(output);

    await expect(readFile(unmanaged, 'utf8')).resolves.toBe('authored resource\n');
    await expect(readFile(settings, 'utf8')).resolves.toBe('{"local":true}\n');
  });

  it('refuses an unmanaged collision even when the bytes match', async () => {
    await transpile(output);
    const unmanaged = join(scratch, 'AGENTS.md');
    const sameContents = await readFile(join(output, 'AGENTS.md'), 'utf8');
    await writeFile(unmanaged, sameContents);

    await expect(transpile(scratch)).rejects.toThrow(/Output conflict: AGENTS\.md/u);
    await expect(tree(scratch)).resolves.not.toContain(MANIFEST);
    await expect(readFile(unmanaged, 'utf8')).resolves.toBe(sameContents);
  });

  it.each(['fresh', 'publish'] as const)('removes a failed %s destination and permits retry', async (mode) => {
    vi.mocked(copyFile)
      .mockImplementationOnce((source, destination) => cp(String(source), String(destination)))
      .mockRejectedValueOnce(new Error('installation interrupted'));
    const options = { [mode]: true };

    await expect(transpile(output, undefined, options)).rejects.toThrow('installation interrupted');
    await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' });

    await transpile(output, undefined, options);

    await expect(tree(output)).resolves.toContain('settings.json');
  });

  it('permits a trusted private publish parent without trusting unsafe ancestors', async () => {
    const fs = await vi.importActual<{ lstat: typeof lstat }>('node:fs/promises');
    vi.mocked(lstat).mockImplementation(async (path, options) => {
      const entry = await fs.lstat(path, options);
      if (path === '/') {
        Object.defineProperty(entry, 'uid', { value: 65_534 });
      }
      return entry;
    });

    await expect(transpile(output, undefined, { publish: true })).rejects.toThrow(
      'Unsafe transpile output directory: /',
    );

    await transpile(output, undefined, { publish: true, trustedPublishParent: scratch });

    await expect(tree(output)).resolves.toContain('settings.json');
    await expect(
      transpile(join(scratch, 'nested', 'output'), undefined, { publish: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('direct child');
    await expect(
      transpile(join(scratch, 'fresh'), undefined, { fresh: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('direct child');
    await expect(transpile(output, undefined, { publish: true, trustedPublishParent: scratch })).rejects.toMatchObject({
      code: 'EEXIST',
    });

    await chmod(scratch, 0o777);

    await expect(
      transpile(join(scratch, 'unsafe'), undefined, { publish: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('Unsafe transpile output directory');

    await chmod(scratch, 0o700);
  });

  it('refuses shared-writable ancestors and existing managed directories', async () => {
    const shared = join(scratch, 'shared');
    await mkdir(shared);
    await chmod(shared, 0o777);
    const destination = join(shared, 'config');

    await expect(transpile(destination)).rejects.toThrow('Unsafe transpile output directory');
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });

    const managed = join(output, SKILLS);
    await mkdir(managed, { recursive: true });
    await chmod(managed, 0o777);

    await expect(transpile(output)).rejects.toThrow('Unsafe transpile output directory');
    await expect(tree(output)).resolves.toStrictEqual([SKILLS]);
  });

  it('publishes a separate tree without evals or test sources, retaining runtime and authored resources', async () => {
    await transpile(output);
    const publish = join(scratch, 'publish');
    await runCli('--publish', publish);

    await expect(transpile(output, undefined, { publish: true })).rejects.toMatchObject({ code: 'EEXIST' });

    const published = await tree(publish);

    expect(published.filter((path) => /(?:^|\/)evals(?:\/|$)|\.test\.ts$/u.test(path))).toStrictEqual([]);
    expect(published).not.toContain(MANIFEST);

    const retained = [
      'settings.json',
      'mcp.json',
      'skills/ops/log-analysis/SKILL.md',
      'skills/ops/log-analysis/scripts/summarize-log.sh',
      'skills/ops/amber/references/commands.md',
      'skills/ops/makefile/assets/install.mk',
      'skills/ops/amber/templates/library.ab',
    ];
    for (const rel of retained) {
      await expect(readFile(join(publish, rel), 'utf8')).resolves.toBe(await readFile(join(output, rel), 'utf8'));
    }
    await access(join(publish, 'skills/ops/log-analysis/scripts/summarize-log.sh'), constants.X_OK);
  });
});
