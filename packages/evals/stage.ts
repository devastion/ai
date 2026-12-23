import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { isRecord } from '@devastion/shared/json';
import { parse } from 'yaml';

import { sessionLimits } from './config.ts';
import type { Skill } from './fixtures.ts';

// A skill file the model may load on its own.
export type SkillFile = {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
};

export type StagedSkill = {
  name: string;
  // The staged SKILL.md, passed to `agent --skill`.
  path: string;
  skill: SkillFile;
  text: string;
  references: ReadonlyArray<string>;
  assets: ReadonlyArray<string>;
};

export type Workspace = {
  root: string;
  cwd: string;
  agentDir: string;
  skills: Map<string, StagedSkill>;
  close: () => void;
};

// The eval sessions' pi settings: no compaction, agent-level retries or cache
// warming. Provider requests still retry EVAL_MAX_RETRIES times, for rate limits.
function agentSettings() {
  return {
    compaction: { enabled: false },
    retry: {
      enabled: false,
      provider: { maxRetries: sessionLimits().maxRetries },
    },
    cacheWarming: 'off',
  };
}

// The YAML block that opens a SKILL.md. Matches "---\nname: x\n---\nBody";
// rejects "name: x\n---" (no opening fence).
const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

// Reads `dir/SKILL.md`. Returns undefined unless its frontmatter names the
// skill after its folder, has a description and allows model invocation.
export function readSkill(dir: string): SkillFile | undefined {
  const filePath = join(dir, 'SKILL.md');
  const match = frontmatter.exec(readFileSync(filePath, 'utf8'));
  if (!match) {
    return undefined;
  }
  let data: unknown;
  try {
    data = parse(match[1] ?? '');
  } catch {
    return undefined;
  }
  if (!isRecord(data)) {
    return undefined;
  }
  const { name, description } = data;
  if (
    typeof name !== 'string' ||
    name !== basename(dir) ||
    typeof description !== 'string' ||
    !description.trim() ||
    data['disable-model-invocation'] === true
  ) {
    return undefined;
  }
  return { name, description, filePath, baseDir: dir };
}

const ownerOnly = 0o600;

function stageFile(source: string, dest: string): void {
  if (!lstatSync(source).isFile()) {
    throw new Error(`Not a regular fixture file: ${source}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, readFileSync(source), { flag: 'wx', mode: ownerOnly });
}

function stageFolder(source: string, dest: string): Array<string> {
  const dir = lstatSync(source, { throwIfNoEntry: false });
  if (!dir) {
    return [];
  }
  if (!dir.isDirectory()) {
    throw new Error(`Not a fixture directory: ${source}`);
  }
  return readdirSync(source, { withFileTypes: true }).flatMap((entry) => {
    const from = join(source, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      return stageFolder(from, to);
    }
    stageFile(from, to);
    return [to];
  });
}

export function stageSkills(specs: ReadonlyArray<Skill>): Workspace {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'agent-skill-evals-'));
  const close = () => rmSync(root, { force: true, recursive: true });
  try {
    const cwd = join(root, 'workspace');
    const agentDir = join(root, 'agent');
    mkdirSync(cwd);
    mkdirSync(agentDir);
    writeFileSync(
      join(agentDir, 'settings.json'),
      JSON.stringify(agentSettings()),
    );
    const skills = new Map(
      specs.map(({ name, dir }) => {
        const dest = join(cwd, 'skills', name);
        stageFile(join(dir, 'SKILL.md'), join(dest, 'SKILL.md'));
        const skill = readSkill(dest);
        if (!skill) {
          throw new Error(
            `Not an automatically invocable skill: ${join(dir, 'SKILL.md')}`,
          );
        }
        return [
          name,
          {
            name,
            path: skill.filePath,
            skill,
            text: readFileSync(skill.filePath, 'utf8'),
            assets: stageFolder(join(dir, 'assets'), join(dest, 'assets')),
            references: stageFolder(
              join(dir, 'references'),
              join(dest, 'references'),
            ),
          } satisfies StagedSkill,
        ] as const;
      }),
    );
    return { root, cwd, agentDir, skills, close };
  } catch (error) {
    close();
    throw error;
  }
}
