import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, join } from 'node:path';

import release from './pi-bolt-release.json' with { type: 'json' };

type StageMode = 'files' | 'compiled';
type StageOptions = {
  mode: StageMode;
  source: string;
  yaml: string;
  output: string;
};

// Pi-Bolt copies the manifest's directory to packages/coding-agent/.pibolt-plugins/src.
// The standalone build must import its own renderers rather than look up the Pi package at runtime.
const COMPILED_RENDERER = `import { createAllToolRenderers } from '../../../../dist/core/tools/renderers/index.js';
import { createToolRendererExtension } from './src/index.ts';
export default createToolRendererExtension({ loadBuiltIns: async () => createAllToolRenderers() });
`;

function pluginManifest(names: readonly string[]): string {
  const imports = names.map(
    (name, index) => `import ext${index} from ${JSON.stringify(`./extensions/${name}/index.ts`)};`,
  );
  const entries = names.map(
    (name, index) => `  { name: ${JSON.stringify(name)}, factory: ext${index} },`,
  );
  return [
    'import type { InlineExtension } from "@earendil-works/pi-coding-agent";',
    ...imports,
    'const plugins: InlineExtension[] = [',
    ...entries,
    '];',
    'export default plugins;',
    '',
  ].join('\n');
}

async function rejectSourceLinks(path: string): Promise<boolean> {
  const stat = await lstat(path);
  if (stat.isSymbolicLink()) {
    throw new Error(`Symlink in Pi-Bolt source: ${path}`);
  }
  return true;
}

async function checkYamlVersion(path: string): Promise<void> {
  const manifest: unknown = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('version' in manifest) ||
    manifest.version !== release.compiledYamlVersion
  ) {
    throw new Error(`Expected compiled Pi-Bolt yaml version ${release.compiledYamlVersion}`);
  }
}

async function extensionNames(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink in Pi-Bolt source: ${join(directory, entry.name)}`);
    }
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
}

export async function stagePiBoltExtensions({
  mode,
  source,
  yaml,
  output,
}: StageOptions): Promise<void> {
  await mkdir(output);
  const agent = join(source, 'agent');
  const sourceExtensions = join(agent, 'extensions');
  const sourcePackages = join(agent, 'packages');
  for (const path of [agent, sourceExtensions, sourcePackages]) {
    await rejectSourceLinks(path);
  }
  const names = await extensionNames(sourceExtensions);
  const outputExtensions = join(output, 'extensions');
  await mkdir(outputExtensions);
  for (const name of names) {
    const from = join(sourceExtensions, name);
    const to = join(outputExtensions, name);
    await mkdir(to);
    const inputEntry = join(from, 'index.ts');
    const entry = join(to, 'index.ts');
    await rejectSourceLinks(inputEntry);
    await (mode === 'compiled' && name === 'tool-renderer'
      ? writeFile(entry, COMPILED_RENDERER)
      : cp(inputEntry, entry, { filter: rejectSourceLinks }));
    await cp(join(from, 'src'), join(to, 'src'), { recursive: true, filter: rejectSourceLinks });
  }

  const nodeModules = join(output, 'node_modules');
  const scoped = join(nodeModules, '@devastion');
  const libPath = join(scoped, 'pi-lib');
  await mkdir(scoped, { recursive: true });
  if (mode === 'files') {
    await mkdir(join(output, 'packages'));
  }
  await cp(
    join(sourcePackages, 'lib'),
    mode === 'compiled' ? libPath : join(output, 'packages', 'pi-lib'),
    {
      recursive: true,
      filter: (path) => basename(path) !== 'node_modules' && rejectSourceLinks(path),
    },
  );
  if (mode === 'files') {
    await symlink('../../packages/pi-lib', libPath);
  }
  // The caller explicitly selects the package root; package contents may not link outside it.
  const stagedYaml = join(nodeModules, 'yaml');
  await cp(await realpath(yaml), stagedYaml, { recursive: true, filter: rejectSourceLinks });
  if (mode === 'compiled') {
    await checkYamlVersion(stagedYaml);
  }
  await writeFile(join(output, 'plugins.ts'), pluginManifest(names));
}

if (import.meta.main) {
  const NODE_ARGUMENTS = 2;
  const [command, yaml = '', output = '', ...extra] = process.argv.slice(NODE_ARGUMENTS);
  if (
    (command !== 'files' && command !== 'compiled') ||
    yaml === '' ||
    output === '' ||
    extra.length > 0
  ) {
    throw new Error(
      'Usage: node scripts/stage-pi-bolt.ts <files|compiled> <yaml-package-dir> <fresh-output-dir>',
    );
  }
  await stagePiBoltExtensions({
    mode: command,
    source: join(import.meta.dirname, '..'),
    yaml,
    output,
  });
}
