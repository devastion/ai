import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { configDefaults } from '@devastion/pi/config-defaults';
import { checkedResources } from '@devastion/resources/validation';
import { CONFIG_DIR_NAME, getAgentDir } from '@earendil-works/pi-coding-agent';

import {
  agentExportDir as distDir,
  outputSegments,
  workspaceRoot,
} from '../lib/workspace.ts';

const sourceDir = join(import.meta.dirname, '..');

function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch (error) {
    const parent = dirname(path);
    if (
      !(error instanceof Error && 'code' in error && error.code === 'ENOENT') ||
      parent === path
    ) {
      throw error;
    }
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      return canonicalPath(resolve(parent, readlinkSync(path)));
    }
    return join(canonicalPath(parent), basename(path));
  }
}

function lensConfigExists(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
  } catch {
    return true;
  }
}

function liveConfigPaths(outputDirectory: string): Set<string> {
  const home = homedir();
  const defaultDir = join(home, CONFIG_DIR_NAME, 'agent');
  const configuredAgentDir = process.env.PI_CODING_AGENT_DIR;
  const agentDir = getAgentDir();
  const trimmedAgentDir = configuredAgentDir?.trim();
  const mcpAgentDir =
    trimmedAgentDir === '~' || trimmedAgentDir?.startsWith('~/')
      ? resolve(home, trimmedAgentDir.slice(2))
      : trimmedAgentDir || defaultDir;
  const lensDefault = join(home, '.pi-lens', 'config.json');
  const lensInAgent = trimmedAgentDir
    ? resolve(trimmedAgentDir, 'extensions', 'pi-lens.json')
    : undefined;
  const lensConfig =
    process.env.PI_LENS_CONFIG_PATH ||
    (lensInAgent &&
    !lensConfigExists(lensDefault) &&
    lensConfigExists(lensInAgent)
      ? lensInAgent
      : lensDefault);

  // Only direct links installed by the linker intentionally point into this export.
  const defaults = [...configDefaults().keys()]
    .map((name) => resolve(agentDir, name))
    .filter(
      (link) =>
        !(
          lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() &&
          readlinkSync(link) === join(outputDirectory, basename(link))
        ),
    );
  return new Set(
    [
      ...defaults,
      resolve(CONFIG_DIR_NAME, 'settings.json'),
      resolve(workspaceRoot, CONFIG_DIR_NAME, 'settings.json'),
      resolve(configuredAgentDir ?? defaultDir, 'pi-fff.json'),
      resolve(mcpAgentDir, 'mcp-adapter.json'),
      resolve(agentDir, 'prompt-template-model.json'),
      resolve(lensConfig),
    ].map(canonicalPath),
  );
}

function writeArtifact(relativePath: string, contents: Buffer): void {
  let directory = workspaceRoot;
  const parts = relativePath.split('/');
  for (const part of [...outputSegments, ...parts.slice(0, -1)]) {
    directory = join(directory, part);
    mkdirSync(directory, { recursive: true });
    if (!lstatSync(directory).isDirectory()) {
      throw new Error(`Not an output directory: ${directory}`);
    }
  }

  const file = join(distDir, relativePath);
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.nlink > 1)) {
    throw new Error(`Not a regular output file: ${file}`);
  }
  const temporary = mkdtempSync(join(directory, '.pi-export-'));
  try {
    const staged = join(temporary, 'artifact');
    writeFileSync(staged, contents, { flag: 'wx' });
    if (existing) {
      chmodSync(staged, existing.mode & 0o777);
    }
    renameSync(staged, file);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function json(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
}

function addResources(
  source: string,
  directory: string,
  artifacts: Map<string, Buffer>,
): void {
  if (!lstatSync(source).isDirectory()) {
    throw new Error(`Not a source directory: ${source}`);
  }
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const relativePath = `${directory}/${entry.name}`;
    const file = join(source, entry.name);
    if (entry.isDirectory()) {
      addResources(file, relativePath, artifacts);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.test.ts')) {
        continue;
      }
      artifacts.set(relativePath, readFileSync(file));
    } else {
      throw new Error(`Not a regular source file: ${file}`);
    }
  }
}

function collectArtifacts(resourcesOnly: boolean): Map<string, Buffer> {
  const artifacts = new Map<string, Buffer>();
  for (const { kind, path, enabled } of checkedResources()) {
    if (!enabled || kind === 'extensions') {
      continue;
    }
    const output = join(kind, basename(path));
    if (kind === 'skills') {
      addResources(path, output, artifacts);
    } else {
      artifacts.set(output, readFileSync(path));
    }
  }
  if (!resourcesOnly) {
    for (const [path, value] of configDefaults()) {
      artifacts.set(path, json(value));
    }
  }

  for (const name of ['AGENTS.md', 'APPEND_SYSTEM.md']) {
    artifacts.set(name, readFileSync(join(sourceDir, 'instructions', name)));
  }
  return artifacts;
}

function guardLiveConfig(directory: string, paths: Iterable<string>): void {
  const outputDirectory = canonicalPath(directory);
  const profile = canonicalPath(resolve(getAgentDir()));
  if (
    profile === outputDirectory ||
    profile.startsWith(`${outputDirectory}/`) ||
    outputDirectory.startsWith(`${profile}/`)
  ) {
    throw new Error(
      'The export and active agent directories must not overlap.',
    );
  }
  const livePaths = liveConfigPaths(outputDirectory);
  const missingLivePaths = new Set(
    livePaths
      .values()
      .filter((path) => !existsSync(path))
      .map((path) => path.toLowerCase()),
  );
  for (const relativePath of paths) {
    const path = canonicalPath(join(directory, relativePath));
    if (
      livePaths.has(path) ||
      (!existsSync(path) && missingLivePaths.has(path.toLowerCase()))
    ) {
      throw new Error(`Export would overwrite live config: ${relativePath}`);
    }
  }
}

if (import.meta.main || process.argv[1]?.endsWith('/scripts/build.ts')) {
  const { values } = parseArgs({
    options: { 'resources-only': { type: 'boolean' } },
  });
  const artifacts = collectArtifacts(Boolean(values['resources-only']));
  guardLiveConfig(distDir, artifacts.keys());
  for (const [relativePath, contents] of artifacts) {
    writeArtifact(relativePath, contents);
  }
}
