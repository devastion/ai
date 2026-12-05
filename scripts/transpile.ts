// oxlint-disable max-dependencies, max-lines -- generator and filesystem safety checks
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import type { Stats } from 'node:fs';
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { renderMarkdown } from '@devastion/pi-lib';

import { agentsMd } from '../agent/agents.ts';
import { appendSystemMd } from '../agent/append-system.ts';
import { keybindings } from '../agent/keybindings.ts';
import { mcp } from '../agent/mcp.ts';
import { piFff } from '../agent/pi-fff.ts';
import { presets } from '../agent/presets.ts';
import { agents, prompts, skills } from '../agent/registry.ts';
import { settings } from '../agent/settings.ts';
import { subagents } from '../agent/subagents.ts';

const ROOT = join(import.meta.dirname, '..');
const SKILLS_SRC = join(ROOT, 'agent', 'skills');
const JSON_INDENT = 2;
const DIST = join(ROOT, 'dist');

type Output = Readonly<{ rel: string; text: string }>;
type TranspileOptions = Readonly<{
  fresh?: boolean;
  publish?: boolean;
  /** Caller guarantees this parent cannot be replaced by an untrusted process. */
  trustedPublishParent?: string;
}>;

function json(rel: string, value: unknown): Output {
  return { rel, text: `${JSON.stringify(value, undefined, JSON_INDENT)}\n` };
}

// Hand-written SKILL.md files of registered skills never reach dist: the generated one wins.
function skillsFilter(
  generated: ReadonlySet<string>,
  publish: boolean,
): (source: string) => Promise<boolean> {
  return async (source) => {
    const sourceStat = await lstat(source);
    if (sourceStat.isSymbolicLink()) {
      throw new Error(`Symlink in skills source: ${source}`);
    }
    const rel = relative(SKILLS_SRC, source);
    if (publish) {
      const name = basename(rel);
      if (
        sourceStat.isDirectory() ? name === 'evals' : /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(name)
      ) {
        return false;
      }
    }
    return !generated.has(rel) && !rel.endsWith('skill.ts');
  };
}

// Mirrors $PI_CODING_AGENT_DIR. Render everything in memory first so a render error leaves dist untouched.
function renderOutputs(): readonly Output[] {
  return [
    json('settings.json', settings),
    json('mcp.json', mcp),
    json('keybindings.json', keybindings),
    json('pi-fff.json', piFff),
    json('subagents.json', subagents),
    json('presets.json', presets),
    { rel: 'AGENTS.md', text: agentsMd },
    { rel: 'APPEND_SYSTEM.md', text: appendSystemMd },
    // Flat: pi-subagents reads an agents directory without descending into subdirectories.
    ...agents.map((entry) => ({
      rel: join('agents', `${basename(entry.file)}.md`),
      text: renderMarkdown(entry.doc),
    })),
    // Flat: pi reads a prompts directory without descending into subdirectories.
    ...prompts.map((entry) => ({
      rel: join('prompts', `${entry.name}.md`),
      text: renderMarkdown(entry.doc),
    })),
    ...skills.map((entry) => ({
      rel: join('skills', entry.dir, 'SKILL.md'),
      text: renderMarkdown(entry.doc),
    })),
  ];
}

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function canonicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!missing(error)) {
      throw error;
    }
    try {
      await lstat(path);
      throw new Error(`Invalid symlink in output path: ${path}`, { cause: error });
    } catch (statError) {
      if (!missing(statError)) {
        throw statError;
      }
    }
    const parent = dirname(path);
    if (parent === path) {
      throw error;
    }
    return join(await canonicalPath(parent), basename(path));
  }
}

function contains(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../'));
}

async function validateDestination(
  outputRoot: string,
  source: string,
  outputs: readonly Output[],
): Promise<void> {
  const sourceRoot = await realpath(source);
  const managed = [
    'skills',
    'agents',
    'prompts',
    ...outputs.filter(({ rel }) => !rel.includes('/')).map(({ rel }) => rel),
  ];
  if (
    contains(sourceRoot, outputRoot) ||
    managed.some((entry) => contains(join(outputRoot, entry), sourceRoot))
  ) {
    throw new Error('Output overlaps source tree');
  }
}

async function canonicalDestination(destination: string): Promise<string> {
  try {
    const destinationStat = await lstat(destination);
    if (destinationStat.isSymbolicLink()) {
      throw new Error('Output directory must not be a symlink');
    }
  } catch (error) {
    if (!missing(error)) {
      throw error;
    }
  }
  return canonicalPath(resolve(destination));
}

const GROUP_OR_OTHER_WRITE = 0o022;
const STICKY = 0o1000;
const PRIVATE_DIRECTORY = 0o700;

function checkDirectory(path: string, stat: Stats, allowSticky: boolean): void {
  const uid = process.geteuid?.();
  if (
    uid === undefined ||
    !stat.isDirectory() ||
    (stat.uid !== uid && stat.uid !== 0) ||
    // oxlint-disable-next-line eslint/no-bitwise -- test POSIX permission bits
    ((stat.mode & GROUP_OR_OTHER_WRITE) !== 0 && !(allowSticky && (stat.mode & STICKY) !== 0))
  ) {
    throw new Error(`Unsafe transpile output directory: ${path}`);
  }
}

// Check from the filesystem root downward, never writing through the destination's original aliases.
// A sticky ancestor such as /tmp cannot unlink or replace entries owned by the user or root.
async function checkAncestors(path: string, create: boolean): Promise<void> {
  const parent = dirname(path);
  if (parent !== path) {
    await checkAncestors(parent, create);
  }
  let stat;
  try {
    stat = await lstat(path);
  } catch (error) {
    if (!create || !missing(error)) {
      throw error;
    }
    await mkdir(path, { mode: PRIVATE_DIRECTORY });
    stat = await lstat(path);
  }
  checkDirectory(path, stat, true);
}

const MANIFEST = '.transpile-manifest.json';
type Manifest = Record<string, string>;

function digest(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function files(root: string, dir = ''): Promise<Manifest> {
  const result: Manifest = {};
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(result, await files(root, rel));
    } else if (entry.isFile()) {
      result[rel] = digest(await readFile(join(root, rel)));
    } else {
      throw new Error(`Unsupported staged resource: ${rel}`);
    }
  }
  return result;
}

// Reject symlinks and non-directory parents, including for files that no longer exist.
async function existingFile(root: string, rel: string): Promise<string | undefined> {
  let path = root;
  const parts = rel.split('/');
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    let entry;
    try {
      entry = await lstat(path);
    } catch (error) {
      if (missing(error)) {
        return undefined;
      }
      throw error;
    }
    if (index < parts.length - 1) {
      if (!entry.isDirectory()) {
        throw new Error(`Output conflict: ${path}`);
      }
      checkDirectory(path, entry, false);
    } else {
      if (!entry.isFile()) {
        throw new Error(`Output conflict: ${path}`);
      }
      return digest(await readFile(path));
    }
  }
  return undefined;
}

// oxlint-disable-next-line eslint/complexity -- validate untrusted manifest entries
async function previousFiles(root: string, outputs: readonly Output[]): Promise<Manifest> {
  if ((await existingFile(root, MANIFEST)) === undefined) {
    return {};
  }
  const value: unknown = JSON.parse(await readFile(join(root, MANIFEST), 'utf8'));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid transpile manifest');
  }
  const result: Manifest = {};
  for (const [rel, hash] of Object.entries(value)) {
    if (
      !rel ||
      rel
        .split('/')
        .some((part) => !part || part === '.' || part === '..' || part === '__proto__') ||
      !(
        ['skills/', 'agents/', 'prompts/'].some((prefix) => rel.startsWith(prefix)) ||
        rel === 'models.json' ||
        outputs.some((output) => !output.rel.includes('/') && output.rel === rel)
      ) ||
      typeof hash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(hash)
    ) {
      throw new Error('Invalid transpile manifest');
    }
    result[rel] = hash;
  }
  return result;
}

// oxlint-disable-next-line eslint/complexity -- independent collision and mutable-settings checks
async function checkConflicts(root: string, previous: Manifest, next: Manifest): Promise<void> {
  const marked = (await existingFile(root, MANIFEST)) !== undefined;
  for (const rel of Object.keys(next)) {
    const actual = await existingFile(root, rel);
    if (rel === 'settings.json' && marked && actual !== undefined && actual !== previous[rel]) {
      delete next['settings.json'];
    } else if (
      (actual !== undefined && (actual !== next[rel] || !(rel in previous))) ||
      (actual === undefined && rel in previous)
    ) {
      // A destination-provided manifest cannot prove ownership. Never replace differing files.
      throw new Error(`Output conflict: ${rel}. Use --fresh with a new output directory.`);
    }
  }
}

async function installFiles(staging: string, root: string, next: Manifest): Promise<void> {
  // Stale files are preserved: a destination-provided manifest cannot establish ownership.
  for (const rel of Object.keys(next)) {
    if ((await existingFile(root, rel)) === undefined) {
      await mkdir(dirname(join(root, rel)), { recursive: true, mode: PRIVATE_DIRECTORY });
      // Exclusive creation fails closed if a file appeared after conflict checking.
      await copyFile(join(staging, rel), join(root, rel), constants.COPYFILE_EXCL);
    }
  }
}

async function writeManifest(staging: string, root: string, next: Manifest): Promise<void> {
  const manifest = json(MANIFEST, next).text;
  if ((await existingFile(root, MANIFEST)) !== digest(Buffer.from(manifest))) {
    await writeFile(join(staging, MANIFEST), manifest);
    await rename(join(staging, MANIFEST), join(root, MANIFEST));
  }
}

async function stageAndInstall(
  root: string,
  outputs: readonly Output[],
  publish: boolean,
): Promise<void> {
  checkDirectory(root, await lstat(root), false);
  const lock = join(root, '.transpile-lock');
  await mkdir(lock);
  let staging: string | undefined;
  try {
    staging = await mkdtemp(join(root, '.transpile-'));
    const skillsOut = join(staging, 'skills');
    const generated = new Set(skills.map((entry) => join(entry.dir, 'SKILL.md')));
    await cp(SKILLS_SRC, skillsOut, { recursive: true, filter: skillsFilter(generated, publish) });
    await writeFile(join(skillsOut, 'package.json'), `${JSON.stringify({ type: 'module' })}\n`);
    for (const { rel, text } of outputs) {
      const target = join(staging, rel);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text);
    }
    const next = await files(staging);
    const previous = await previousFiles(root, outputs);
    await checkConflicts(root, previous, next);
    await installFiles(staging, root, next);
    if (!publish) {
      await writeManifest(staging, root, next);
    }
  } finally {
    if (staging !== undefined) {
      await rm(staging, { recursive: true, force: true });
    }
    await rm(lock, { recursive: true, force: true });
  }
}

async function checkPublishParent(
  root: string,
  publish: boolean,
  trustedParent?: string,
): Promise<void> {
  if (trustedParent === undefined) {
    await checkAncestors(dirname(root), false);
    return;
  }
  const parent = await realpath(trustedParent);
  if (!publish || dirname(root) !== parent) {
    throw new Error('Publish destination must be a direct child of the trusted parent');
  }
  checkDirectory(parent, await lstat(parent), false);
}

export async function transpile(
  destination: string,
  source = join(ROOT, 'agent'),
  { fresh = false, publish = false, trustedPublishParent }: TranspileOptions = {},
): Promise<number> {
  const outputs = renderOutputs();
  const root = await canonicalDestination(destination);
  await validateDestination(root, source, outputs);
  await validateDestination(root, join(ROOT, 'agent'), outputs);
  const exclusive = fresh || publish;
  // Non-recursive creation claims a fresh destination or fails without touching it.
  if (exclusive) {
    await checkPublishParent(root, publish, trustedPublishParent);
    await mkdir(root, { mode: PRIVATE_DIRECTORY });
  } else {
    await checkAncestors(root, true);
  }
  try {
    await stageAndInstall(root, outputs, publish);
  } catch (error) {
    if (exclusive) {
      try {
        await rm(root, { recursive: true, force: true });
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], `Could not clean failed output: ${root}`, {
          cause: cleanupError,
        });
      }
    }
    throw error;
  }
  return outputs.length;
}

if (import.meta.main) {
  const ARGUMENT_OFFSET = 2;
  const { positionals: args, values } = parseArgs({
    args: process.argv.slice(ARGUMENT_OFFSET),
    options: { fresh: { type: 'boolean' }, publish: { type: 'boolean' } },
    allowPositionals: true,
  });
  const [target] = args;
  const { fresh = false, publish = false } = values;
  if (args.length > 1 || target === '' || ((fresh || publish) && target === undefined)) {
    throw new Error(
      'Usage: node scripts/transpile.ts [output-directory] or (--fresh | --publish) new-output-directory',
    );
  }
  const destination = target === undefined ? DIST : resolve(target);
  const count = await transpile(destination, undefined, { fresh, publish });
  // oxlint-disable-next-line no-console -- CLI script output
  console.log(`Transpiled ${String(count)} generated files to ${destination}`);
}
