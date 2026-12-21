import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { asRecord } from '@devastion/shared/json';
import { installSkills } from 'skills';
import type { SkillSource } from 'skills';

import { isPathWithin } from './path.ts';

export const skillSubcommands = [
  'find',
  'add',
  'list',
  'remove',
  'update',
] as const;
export type SkillSubcommand = (typeof skillSubcommands)[number];

const aliases: Readonly<Record<string, SkillSubcommand>> = {
  ls: 'list',
  rm: 'remove',
};

// A first word that is not a subcommand is a search query, as in pi-skills-sh.
export function parseSkillCommand(args: string): {
  kind: SkillSubcommand;
  arg: string;
} {
  const text = args.trim();
  const [head = '', ...rest] = text.split(/\s+/u);
  const kind = skillSubcommands.find((name) => name === head) ?? aliases[head];
  return kind ? { kind, arg: rest.join(' ') } : { kind: 'find', arg: text };
}

// `resolveSource` ignores the `@skill` suffix, so the extension splits it off.
const shorthand = /^([\w.-]+\/[\w.-]+)@([^\s/@]+)$/u;

export function parseSource(input: string): { repo: string; skill?: string } {
  const text = input.trim();
  const [, repo, skill] = shorthand.exec(text) ?? [];
  return repo && skill ? { repo, skill } : { repo: text };
}

export interface InstalledRecord {
  repo: string;
  skill: string;
  installedAt: string;
}

export type Manifest = Record<string, InstalledRecord>;

export interface StagedSkill {
  skill: string;
  dir: string;
}

export interface ProjectSkill {
  name: string;
  record: InstalledRecord | undefined;
  missing: boolean;
}

export function skillsDir(cwd: string): string {
  return join(cwd, '.pi', 'skills');
}

// Lives outside .pi/skills so pi does not load it as a skill.
function manifestPath(cwd: string): string {
  return join(cwd, '.pi', 'skills-sh.json');
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export async function readManifest(cwd: string): Promise<Manifest> {
  let text: string;
  try {
    text = await readFile(manifestPath(cwd), 'utf8');
  } catch (error) {
    if (isNotFound(error)) {
      return {};
    }
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Refuse to overwrite a file the user may need to repair.
    throw new Error('.pi/skills-sh.json is not valid JSON.');
  }
  const skills = asRecord(asRecord(value)?.skills) ?? {};
  const manifest: Manifest = {};
  for (const [name, entry] of Object.entries(skills)) {
    const record = asRecord(entry);
    if (
      typeof record?.repo === 'string' &&
      typeof record.skill === 'string' &&
      typeof record.installedAt === 'string'
    ) {
      manifest[name] = {
        repo: record.repo,
        skill: record.skill,
        installedAt: record.installedAt,
      };
    }
  }
  return manifest;
}

async function writeManifest(cwd: string, manifest: Manifest): Promise<void> {
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  await mkdir(join(cwd, '.pi'), { recursive: true });
  await writeFile(
    manifestPath(cwd),
    `${JSON.stringify({ version: 1, skills: sorted }, null, 2)}\n`,
  );
}

const safeName = /^[a-z0-9][a-z0-9._-]*$/u;

function skillPath(cwd: string, name: string): string {
  const target = join(skillsDir(cwd), name);
  if (!safeName.test(name) || !isPathWithin(skillsDir(cwd), target)) {
    throw new Error(`Unsafe skill folder name: ${name}`);
  }
  return target;
}

async function isPresent(path: string): Promise<boolean> {
  try {
    return (await stat(join(path, 'SKILL.md'))).isFile();
  } catch {
    return false;
  }
}

export async function stageSkills(
  source: SkillSource,
  names: ReadonlyArray<string>,
): Promise<{ root: string; skills: Array<StagedSkill> }> {
  const root = await mkdtemp(join(tmpdir(), 'pi-skill-'));
  try {
    // The library writes to <root>/.agents/skills; the copy into .pi/skills happens later.
    const result = await installSkills(source, {
      cwd: root,
      skills: names,
      agents: ['universal'],
      scope: 'project',
      mode: 'copy',
      lockfile: false,
      gitignore: false,
      telemetry: false,
      symlinks: 'reject',
    });
    if (result.failed.length > 0) {
      throw new Error(
        result.failed
          .map((failure) => `${failure.skill}: ${failure.message}`)
          .join('\n'),
      );
    }
    return {
      root,
      skills: result.installed.map((target) => ({
        skill: target.skill,
        dir: target.path,
      })),
    };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

export async function installedState(
  cwd: string,
  name: string,
): Promise<'absent' | 'tracked' | 'untracked'> {
  try {
    await stat(skillPath(cwd, name));
  } catch {
    return 'absent';
  }
  return name in (await readManifest(cwd)) ? 'tracked' : 'untracked';
}

export async function placeSkill(
  cwd: string,
  repo: string,
  staged: StagedSkill,
  replace = false,
): Promise<string> {
  const name = basename(staged.dir);
  const target = skillPath(cwd, name);
  const state = await installedState(cwd, name);
  if (state === 'untracked') {
    throw new Error(
      `.pi/skills/${name} exists and was not installed by /skill.`,
    );
  }
  if (state === 'tracked' && !replace) {
    throw new Error(`${name} is already installed.`);
  }
  await rm(target, { recursive: true, force: true });
  await mkdir(skillsDir(cwd), { recursive: true });
  await cp(staged.dir, target, { recursive: true });
  const manifest = await readManifest(cwd);
  manifest[name] = {
    repo,
    skill: staged.skill,
    installedAt: new Date().toISOString(),
  };
  await writeManifest(cwd, manifest);
  return name;
}

export async function removeSkill(cwd: string, name: string): Promise<void> {
  const target = skillPath(cwd, name);
  const manifest = await readManifest(cwd);
  if (!(name in manifest)) {
    throw new Error(`${name} was not installed by /skill.`);
  }
  await rm(target, { recursive: true, force: true });
  await writeManifest(
    cwd,
    Object.fromEntries(
      Object.entries(manifest).filter(([key]) => key !== name),
    ),
  );
}

export async function listProjectSkills(
  cwd: string,
): Promise<Array<ProjectSkill>> {
  const entries = await readdir(skillsDir(cwd), { withFileTypes: true }).catch(
    () => [],
  );
  const present = new Set<string>();
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      (await isPresent(join(skillsDir(cwd), entry.name)))
    ) {
      present.add(entry.name);
    }
  }
  const manifest = await readManifest(cwd);
  const names = new Set([...present, ...Object.keys(manifest)]);
  return [...names]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({
      name,
      record: manifest[name],
      missing: !present.has(name),
    }));
}
