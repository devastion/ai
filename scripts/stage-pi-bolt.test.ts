import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import release from './pi-bolt-release.json' with { type: 'json' };
import { stagePiBoltExtensions } from './stage-pi-bolt.ts';

const RENDERER_ENTRY = "export { default } from './src/index.ts';\n";
const WORKSPACE_PACKAGE = '{"name":"@devastion/pi-lib"}\n';

async function writeFixture(root: string, path: string, content: string): Promise<void> {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

function readText(root: string, path: string): Promise<string> {
  return readFile(join(root, path), 'utf8');
}

describe('extension staging for Pi-Bolt', () => {
  let scratch: string;

  beforeEach(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'pi-bolt-stage-test-'));
  });

  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  it('stages the same named extensions for file loading and compilation', async () => {
    const source = join(scratch, 'repo');
    const yaml = join(scratch, 'yaml');
    const files = join(scratch, 'files');
    const compiled = join(scratch, 'compiled');
    const fixture = 'export default () => {};\n';
    await writeFixture(source, 'agent/extensions/tool-renderer/index.ts', RENDERER_ENTRY);
    await writeFixture(source, 'agent/extensions/tool-renderer/src/index.ts', fixture);
    await writeFixture(source, 'agent/extensions/other-plugin/index.ts', fixture);
    await writeFixture(source, 'agent/extensions/other-plugin/src/index.ts', fixture);
    await writeFixture(source, 'agent/extensions/other-plugin/tests/not-shipped.ts', fixture);
    await writeFixture(source, 'agent/packages/lib/package.json', WORKSPACE_PACKAGE);
    await writeFixture(source, 'agent/packages/lib/node_modules/yaml/ignored.js', fixture);
    await writeFixture(yaml, 'index.js', fixture);
    await writeFixture(yaml, 'package.json', JSON.stringify({ version: release.compiledYamlVersion }));

    await stagePiBoltExtensions({ mode: 'files', source, yaml, output: files });
    await stagePiBoltExtensions({ mode: 'compiled', source, yaml, output: compiled });

    const manifest = await readText(files, 'plugins.ts');

    await expect(readText(compiled, 'plugins.ts')).resolves.toBe(manifest);
    expect([...manifest.matchAll(/name: "(?<name>[^"]+)"/gu)].map((match) => match.groups?.['name'])).toStrictEqual([
      'other-plugin',
      'tool-renderer',
    ]);
    expect(manifest).toContain('import ext0 from "./extensions/other-plugin/index.ts";');
    expect(manifest).toContain('import ext1 from "./extensions/tool-renderer/index.ts";');
    await expect(readText(files, 'extensions/tool-renderer/index.ts')).resolves.toBe(RENDERER_ENTRY);
    await expect(readText(compiled, 'extensions/tool-renderer/index.ts')).resolves.toContain(
      "from '../../../../dist/core/tools/renderers/index.js'",
    );
    await expect(readText(source, 'agent/extensions/tool-renderer/index.ts')).resolves.toBe(RENDERER_ENTRY);
    await expect(readlink(join(files, 'node_modules/@devastion/pi-lib'))).resolves.toBe('../../packages/pi-lib');

    for (const stage of [files, compiled]) {
      await expect(readText(stage, 'extensions/other-plugin/src/index.ts')).resolves.toBe(fixture);
      await expect(readText(stage, 'node_modules/yaml/index.js')).resolves.toBe(fixture);
      await expect(readText(stage, 'node_modules/@devastion/pi-lib/package.json')).resolves.toBe(WORKSPACE_PACKAGE);
      await expect(
        readText(stage, 'node_modules/@devastion/pi-lib/node_modules/yaml/ignored.js'),
      ).rejects.toMatchObject({
        code: 'ENOENT',
      });
      await expect(readText(stage, 'extensions/other-plugin/tests/not-shipped.ts')).rejects.toMatchObject({
        code: 'ENOENT',
      });
    }
  });

  it.each(['files', 'compiled'] as const)('rejects source symlinks in %s mode', async (mode) => {
    const yaml = join(scratch, 'yaml');
    const ext = 'agent/extensions/tool-renderer';
    await writeFixture(scratch, 'agent/packages/lib/package.json', WORKSPACE_PACKAGE);
    await writeFixture(scratch, `${ext}/src/index.ts`, RENDERER_ENTRY);
    await writeFixture(scratch, 'outside.ts', RENDERER_ENTRY);
    const outside = join(scratch, 'outside.ts');
    const entry = join(scratch, ext, 'index.ts');
    const linkedSource = join(scratch, ext, 'src', 'linked.ts');
    await symlink(outside, entry);

    await expect(
      stagePiBoltExtensions({ mode, source: scratch, yaml, output: join(scratch, 'entry') }),
    ).rejects.toThrow('Symlink in Pi-Bolt source');

    await rm(entry);
    await writeFile(entry, RENDERER_ENTRY);
    await symlink(outside, linkedSource);

    await expect(
      stagePiBoltExtensions({ mode, source: scratch, yaml, output: join(scratch, 'nested') }),
    ).rejects.toThrow('Symlink in Pi-Bolt source');
  });

  it('rejects a compiled YAML package that differs from the shared version pin', async () => {
    await mkdir(join(scratch, 'agent/extensions'), { recursive: true });
    await writeFixture(scratch, 'agent/packages/lib/package.json', WORKSPACE_PACKAGE);
    await writeFixture(scratch, 'yaml/package.json', '{"version":"0.0.0"}');

    await expect(
      stagePiBoltExtensions({
        mode: 'compiled',
        source: scratch,
        yaml: join(scratch, 'yaml'),
        output: join(scratch, 'compiled'),
      }),
    ).rejects.toThrow(`Expected compiled Pi-Bolt yaml version ${release.compiledYamlVersion}`);
  });

  it('does not overwrite an existing destination', async () => {
    const output = join(scratch, 'existing');
    await writeFixture(output, 'plugins.ts', 'keep this\n');

    await expect(
      stagePiBoltExtensions({ mode: 'compiled', source: scratch, yaml: scratch, output }),
    ).rejects.toMatchObject({
      code: 'EEXIST',
    });
    await expect(readText(output, 'plugins.ts')).resolves.toBe('keep this\n');
  });
});
