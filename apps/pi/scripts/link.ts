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
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { configDefaults } from '@devastion/pi/config-defaults';
import { discoverResources } from '@devastion/resources/discovery';
import { getAgentDir } from '@earendil-works/pi-coding-agent';

import { agentExportDir, workspaceRoot } from '../lib/workspace.ts';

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
const source = unlink ? agentExportDir : realpathSync.native(agentExportDir);
const profile = process.env.PI_CODING_AGENT_DIR
  ? resolve(getAgentDir())
  : join(homedir(), '.config', 'pi', 'agent');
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

function syncDirectory(
  from: string,
  to: string,
  remove: boolean,
  current: string,
) {
  if (!remove && !lstatSync(from, { throwIfNoEntry: false })?.isDirectory()) {
    conflict(from, 'missing export directory, run the build first');
    return;
  }
  if (
    remove
      ? !lstatSync(to, { throwIfNoEntry: false })?.isDirectory()
      : !ensureDirectory(to)
  ) {
    return;
  }
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const input = join(from, entry.name);
    const output = join(to, entry.name);
    if (entry.isDirectory()) {
      syncDirectory(input, output, remove, join(current, entry.name));
    } else if (entry.isFile() && !entry.name.endsWith('.test.ts')) {
      if (!remove && !lstatSync(input, { throwIfNoEntry: false })?.isFile()) {
        conflict(input, 'missing export, run the build first');
      } else {
        syncFile(input, output, remove);
      }
    }
  }
}

function syncProfile(target: string) {
  for (const directory of [
    source,
    join(workspaceRoot, 'apps/pi'),
    join(workspaceRoot, 'domains'),
  ]) {
    if (
      directory === target ||
      directory.startsWith(`${target}${sep}`) ||
      target.startsWith(`${directory}${sep}`)
    ) {
      throw new Error(
        'The profile must not overlap the export or resource sources.',
      );
    }
  }
  const names = [
    'AGENTS.md',
    'APPEND_SYSTEM.md',
    ...(resourcesOnly ? [] : configDefaults().keys()),
  ];
  for (const name of names) {
    const from = join(source, name);
    if (unlink || lstatSync(from, { throwIfNoEntry: false })?.isFile()) {
      syncFile(from, join(target, name), Boolean(unlink));
    } else {
      conflict(from, 'missing export, run the build first');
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
          : join(
              workspaceRoot,
              'apps',
              'pi',
              'packages',
              owner,
              'extensions',
              file,
            );
      syncFile(path, to, remove, legacy);
      continue;
    }
    const parent = join(source, kind);
    const from = join(parent, file);
    if (
      !remove &&
      !lstatSync(parent, { throwIfNoEntry: false })?.isDirectory()
    ) {
      conflict(parent, 'missing export directory, run the build first');
    } else if (kind === 'skills') {
      syncDirectory(from, to, remove, path);
    } else if (remove || lstatSync(from, { throwIfNoEntry: false })?.isFile()) {
      syncFile(from, to, remove);
    } else {
      conflict(from, 'missing export, run the build first');
    }
  }
  // An old link can still load retired code. Report only links pointing at this checkout.
  const active = new Map(
    resources.map(({ kind, path }) => [join(kind, basename(path)), path]),
  );
  function inspect(dir: string) {
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
      return;
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (
        entry.isDirectory() &&
        relative(target, file).startsWith(`skills${sep}`)
      ) {
        inspect(file);
      }
      if (!entry.isSymbolicLink()) {
        continue;
      }
      const key = relative(target, file);
      const [kind, name, ...rest] = key.split(sep);
      if (!kind || !name) {
        continue;
      }
      const current = active.get(join(kind, name));
      const link = readlinkSync(file);
      const retired =
        kind === 'extensions'
          ? !current &&
            (link === join(workspaceRoot, 'apps/pi/extensions', name) ||
              ((link.startsWith(join(workspaceRoot, 'domains') + sep) ||
                link.startsWith(
                  join(workspaceRoot, 'apps/pi/packages') + sep,
                )) &&
                link.endsWith(`/extensions/${name}`)))
          : link === join(source, key) &&
            (!current ||
              !lstatSync(join(current, ...rest), { throwIfNoEntry: false }));
      if (retired) {
        conflict(file, 'stale checkout link, review and remove manually');
      }
    }
  }
  for (const kind of ['extensions', 'skills', 'agents', 'prompts']) {
    inspect(join(target, kind));
  }
}

if (unlink) {
  const existing = lstatSync(profile, { throwIfNoEntry: false });
  if (existing?.isDirectory()) {
    syncProfile(realpathSync.native(profile));
  }
} else if (ensureDirectory(profile)) {
  syncProfile(realpathSync.native(profile));
}
