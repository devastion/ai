import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { discoverResources } from '@devastion/resources/discovery';

const {
  values: {
    force,
    unlink,
    'resources-only': resourcesOnly,
    extension: extensions = [],
  },
} = parseArgs({
  options: {
    force: { type: 'boolean', short: 'f' },
    unlink: { type: 'boolean', short: 'u' },
    'resources-only': { type: 'boolean' },
    extension: { type: 'string', multiple: true },
  },
});
const root = resolve(import.meta.dirname, '../..');
const source = realpathSync.native(join(root, 'dist', 'agent'));
const profile = join(homedir(), '.config', 'pi', 'agent');
const resources = discoverResources();
const modules = resources.filter(
  (item) =>
    item.kind === 'extensions' &&
    (!extensions.length || extensions.includes(item.name)),
);
for (const name of extensions) {
  if (!modules.some((item) => item.name === name)) {
    throw new Error(`Unknown extension: ${name}`);
  }
}

function conflict(path: string, reason: string): void {
  process.stderr.write(`Skipped ${path}: ${reason}\n`);
  process.exitCode = 1;
}

function ensureDirectory(path: string): boolean {
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing && !existing.isDirectory()) {
    conflict(path, 'not a directory (directory symlinks are not followed)');
    return false;
  }
  if (!existing) {
    mkdirSync(path, { recursive: true });
  }
  return true;
}

function linkFile(from: string, to: string, legacy?: string): void {
  const existing = lstatSync(to, { throwIfNoEntry: false });
  if (!existing) {
    symlinkSync(from, to);
    return;
  }

  const parent = dirname(to);
  const current = existing.isSymbolicLink() ? readlinkSync(to) : undefined;
  if (current === from) {
    return;
  }
  if (!existing.isFile() && !existing.isSymbolicLink()) {
    conflict(to, 'not a file or symlink');
    return;
  }

  const moved =
    legacy &&
    current === legacy &&
    !lstatSync(legacy, { throwIfNoEntry: false });
  if (!force && !moved) {
    conflict(to, 'already exists (use --force to replace it)');
    return;
  }

  const temporary = mkdtempSync(join(parent, '.pi-link-'));
  try {
    const staged = join(temporary, 'link');
    symlinkSync(from, staged);
    renameSync(staged, to);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function syncFile(from: string, to: string, remove: boolean, legacy?: string) {
  if (!remove) {
    linkFile(from, to, legacy);
  } else if (
    lstatSync(to, { throwIfNoEntry: false })?.isSymbolicLink() &&
    readlinkSync(to) === from
  ) {
    rmSync(to);
  }
}

function syncDirectory(from: string, to: string, remove: boolean) {
  if (!lstatSync(from, { throwIfNoEntry: false })?.isDirectory()) {
    if (!remove) {
      conflict(from, 'missing export directory, run the build first');
    }
    return;
  }
  if (
    remove
      ? !lstatSync(to, { throwIfNoEntry: false })?.isDirectory()
      : !ensureDirectory(to)
  ) {
    return;
  }
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const input = join(from, entry.name);
    const output = join(to, entry.name);
    if (entry.isDirectory()) {
      syncDirectory(input, output, remove);
    } else if (entry.isFile()) {
      syncFile(input, output, remove);
    }
  }
}

function syncProfile(target: string) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (
      resourcesOnly &&
      !['AGENTS.md', 'APPEND_SYSTEM.md'].includes(entry.name)
    ) {
      continue;
    }
    if (['agents', 'prompts', 'skills', 'extensions'].includes(entry.name)) {
      continue;
    }
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) {
      syncDirectory(from, to, Boolean(unlink));
    }
    if (entry.isFile()) {
      syncFile(from, to, Boolean(unlink));
    }
  }
  for (const resource of [
    ...resources.filter((item) => item.kind !== 'extensions'),
    ...modules,
  ]) {
    const { kind, path, enabled, owner } = resource;
    const remove = Boolean(unlink || !enabled);
    const dir = join(target, kind);
    if (
      remove
        ? !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
        : !ensureDirectory(dir)
    ) {
      continue;
    }
    const file = basename(path);
    const to = join(dir, file);
    if (kind === 'extensions') {
      const legacy =
        owner === 'global'
          ? undefined
          : join(root, 'apps', 'pi', 'packages', owner, 'extensions', file);
      syncFile(path, to, remove, legacy);
      continue;
    }
    const parent = join(source, kind);
    const from = join(parent, file);
    if (!lstatSync(parent, { throwIfNoEntry: false })?.isDirectory()) {
      if (!remove) {
        conflict(parent, 'missing export directory, run the build first');
      }
    } else if (kind === 'skills') {
      syncDirectory(from, to, remove);
    } else if (remove || lstatSync(from, { throwIfNoEntry: false })?.isFile()) {
      syncFile(from, to, remove);
    } else {
      conflict(from, 'missing export, run the build first');
    }
  }
}

if (unlink) {
  const existing = lstatSync(profile, { throwIfNoEntry: false });
  if (existing?.isDirectory()) {
    syncProfile(realpathSync.native(profile));
  }
} else if (ensureDirectory(profile)) {
  const target = realpathSync.native(profile);
  if (
    source === target ||
    source.startsWith(`${target}${sep}`) ||
    target.startsWith(`${source}${sep}`)
  ) {
    throw new Error('The export and profile directories must not overlap.');
  }
  syncProfile(target);
}
