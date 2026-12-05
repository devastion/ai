import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { constants, existsSync } from 'node:fs';
import { access, cp, readFile, readdir, stat } from 'node:fs/promises';
// oxlint-disable-next-line import/no-namespace -- spy on individual filesystem calls without recording the whole tree
import * as fs from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { agentsMd } from '../agent/agents.ts';
import { createWorkspace } from './transpile-test-workspace.ts';

// Use real filesystem calls unless a test specifically needs to observe or inject a failure.
vi.mock(import('node:fs/promises'), async (importOriginal) => ({ ...(await importOriginal()) }));

const MANIFEST = '.transpile-manifest.json';
const SKILLS = 'skills';

async function tree(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true });
  return entries.toSorted();
}

const test = it.extend('workspace', async ({ signal }, { onCleanup }) => {
  const workspace = await createWorkspace(signal);
  onCleanup(async () => {
    try {
      await workspace.removeScratch();
    } finally {
      vi.restoreAllMocks();
    }
  });
  return workspace;
});

// Generating full trees can exceed Vitest's 5 s default when other suites are running.
describe('transpile CLI', { timeout: 30_000 }, () => {
  test('waits for a cancelled CLI process to terminate before removing its scratch tree', async ({
    signal,
    workspace,
  }) => {
    const controller = new AbortController();
    const running = workspace.runNode(['-e', 'setInterval(() => {}, 1000)'], controller.signal);
    const ended = Promise.allSettled([running]);
    await once(running.nodeChildProcess, 'spawn');
    signal.throwIfAborted();
    const realRm = fs.rm;
    const remove = vi.spyOn(fs, 'rm').mockImplementationOnce(async (...args) => {
      expect(running.nodeChildProcess.signalCode).toBe('SIGKILL');

      await realRm(...args);
    });
    controller.abort();

    await workspace.removeScratch();

    expect(remove).toHaveBeenCalledWith(workspace.scratch, { recursive: true, force: true });
    await expect(ended).resolves.toMatchObject([{ status: 'rejected', reason: { isCanceled: true } }]);
  });

  test('drains an outstanding fixture write and rejects new writes during teardown', async ({ workspace }) => {
    const path = join(workspace.scratch, 'fixture.json');
    const gate = Promise.withResolvers<null>();
    const realWriteFile = fs.writeFile;
    vi.spyOn(fs, 'writeFile').mockImplementationOnce(async (...args) => {
      await gate.promise;
      await realWriteFile(...args);
    });
    const realRm = fs.rm;
    const remove = vi.spyOn(fs, 'rm').mockImplementationOnce(async (...args) => {
      expect(existsSync(path)).toStrictEqual(true);

      await realRm(...args);
    });
    const writing = workspace.writeFile(path, '{}');
    const removing = workspace.removeScratch();
    gate.resolve(null);

    expect(() => workspace.writeFile(path, 'late')).toThrow('workspace is closed');

    await Promise.all([writing, removing]);

    expect(remove).toHaveBeenCalledWith(workspace.scratch, { recursive: true, force: true });
  });

  test('generates a clean authoring tree and leaves an identical repeat unchanged', async ({
    workspace: { output, runCli, runTranspile },
  }) => {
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

    await expect(readFile(join(output, 'AGENTS.md'), 'utf8')).resolves.toBe(agentsMd);
    expect(mcpConfig).toStrictEqual({
      $schema: 'https://pi.dev/schemas/mcp.schema.json',
      mcpServers: {
        context7: {
          type: 'http',
          url: 'https://mcp.context7.com/mcp',
          headers: { Authorization: `Bearer \${CONTEXT7_API_KEY}` },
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

    await runTranspile(output);

    await expect(tree(output)).resolves.toStrictEqual(before);
    await expect(readFile(manifest, 'utf8')).resolves.toBe(contents);

    const afterStat = await stat(manifest);

    expect(afterStat.ino).toBe(beforeStat.ino);
  });

  test('refuses divergent generated content even with a matching manifest and refreshes to a new path', async ({
    workspace: { scratch, output, mkdir, writeFile, runCli, runTranspile },
  }) => {
    // The conflict is confined to this managed file and its forged manifest entry.
    await mkdir(output);
    const generated = join(output, 'AGENTS.md');
    const manifest = join(output, MANIFEST);
    const edited = `${agentsMd}\nLocal changes.\n`;
    const hash = createHash('sha256').update(edited).digest('hex');
    await writeFile(generated, edited);
    const forged = JSON.stringify({ 'AGENTS.md': hash });
    await writeFile(manifest, forged);

    await expect(runTranspile(output)).rejects.toThrow(/Output conflict: AGENTS\.md/u);
    await expect(runTranspile(output, undefined, { fresh: true })).rejects.toMatchObject({ code: 'EEXIST' });

    const refresh = join(scratch, 'review-before-use');
    await runCli('--fresh', refresh);

    await expect(readFile(join(refresh, 'AGENTS.md'), 'utf8')).resolves.toBe(agentsMd);
    await expect(readFile(generated, 'utf8')).resolves.toBe(edited);
    await expect(readFile(manifest, 'utf8')).resolves.toBe(forged);
  });

  test('leaves unmanaged files and locally modified settings alone', async ({
    workspace: { output, writeFile, runTranspile },
  }) => {
    await runTranspile(output);
    const unmanaged = join(output, SKILLS, 'personal.md');
    const settings = join(output, 'settings.json');
    await writeFile(unmanaged, 'authored resource\n');
    await writeFile(settings, '{"local":true}\n');
    await runTranspile(output);

    await expect(readFile(unmanaged, 'utf8')).resolves.toBe('authored resource\n');
    await expect(readFile(settings, 'utf8')).resolves.toBe('{"local":true}\n');
  });

  test('refuses an unmanaged collision even when the bytes match', async ({
    workspace: { scratch, writeFile, runTranspile },
  }) => {
    const unmanaged = join(scratch, 'AGENTS.md');
    await writeFile(unmanaged, agentsMd);

    await expect(runTranspile(scratch)).rejects.toThrow(/Output conflict: AGENTS\.md/u);
    await expect(tree(scratch)).resolves.not.toContain(MANIFEST);
    await expect(readFile(unmanaged, 'utf8')).resolves.toBe(agentsMd);
  });

  test.for(['fresh', 'publish'] as const)(
    'removes a failed %s destination and permits retry',
    async (mode, { workspace: { output, runTranspile } }) => {
      vi.spyOn(fs, 'copyFile')
        .mockImplementationOnce((source, destination) => cp(String(source), String(destination)))
        .mockRejectedValueOnce(new Error('installation interrupted'));
      const options = { [mode]: true };

      await expect(runTranspile(output, undefined, options)).rejects.toThrow('installation interrupted');
      await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' });

      await runTranspile(output, undefined, options);

      await expect(tree(output)).resolves.toContain('settings.json');
    },
  );

  test('permits a trusted private publish parent without trusting unsafe ancestors', async ({
    workspace: { scratch, output, chmod, runTranspile },
  }) => {
    const realLstat = fs.lstat;
    vi.spyOn(fs, 'lstat').mockImplementation(async (path, options) => {
      const entry = await realLstat(path, options);
      if (path === '/') {
        Object.defineProperty(entry, 'uid', { value: 65_534 });
      }
      return entry;
    });

    await expect(runTranspile(output, undefined, { publish: true })).rejects.toThrow(
      'Unsafe transpile output directory: /',
    );

    await runTranspile(output, undefined, { publish: true, trustedPublishParent: scratch });

    await expect(tree(output)).resolves.toContain('settings.json');
    await expect(
      runTranspile(join(scratch, 'nested', 'output'), undefined, { publish: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('direct child');
    await expect(
      runTranspile(join(scratch, 'fresh'), undefined, { fresh: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('direct child');
    await expect(
      runTranspile(output, undefined, { publish: true, trustedPublishParent: scratch }),
    ).rejects.toMatchObject({
      code: 'EEXIST',
    });

    await chmod(scratch, 0o777);

    await expect(
      runTranspile(join(scratch, 'unsafe'), undefined, { publish: true, trustedPublishParent: scratch }),
    ).rejects.toThrow('Unsafe transpile output directory');

    await chmod(scratch, 0o700);
  });

  test('refuses shared-writable ancestors and existing managed directories', async ({
    workspace: { scratch, output, mkdir, chmod, runTranspile },
  }) => {
    const shared = join(scratch, 'shared');
    await mkdir(shared);
    await chmod(shared, 0o777);
    const destination = join(shared, 'config');

    await expect(runTranspile(destination)).rejects.toThrow('Unsafe transpile output directory');
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });

    const managed = join(output, SKILLS);
    await mkdir(managed, { recursive: true });
    await chmod(managed, 0o777);

    await expect(runTranspile(output)).rejects.toThrow('Unsafe transpile output directory');
    await expect(tree(output)).resolves.toStrictEqual([SKILLS]);
  });

  test('publishes a separate tree without evals or test sources, retaining runtime and authored resources', async ({
    workspace: { scratch, output, runCli, runTranspile },
  }) => {
    const publish = join(scratch, 'publish');
    // These trees use separate destinations; publishing does not need the authoring tree as input.
    await Promise.all([runTranspile(output), runCli('--publish', publish)]);

    await expect(runTranspile(output, undefined, { publish: true })).rejects.toMatchObject({ code: 'EEXIST' });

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
