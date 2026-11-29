// oxlint-disable max-dependencies -- the script imports every generated config by design
import { cp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';

import { renderMarkdown } from '@devastion/pi-lib';

import { agentsMd } from '../agent/agents.ts';
import { appendSystemMd } from '../agent/append-system.ts';
import { keybindings } from '../agent/keybindings.ts';
import { piFff } from '../agent/pi-fff.ts';
import { presets } from '../agent/presets.ts';
import { agents, prompts, skills } from '../agent/registry.ts';
import { settings } from '../agent/settings.ts';
import { subagents } from '../agent/subagents.ts';
import { tasksConfig } from '../agent/tasks-config.ts';

const ROOT = join(import.meta.dirname, '..');
const SKILLS_SRC = join(ROOT, 'agent', 'skills');
const JSON_INDENT = 2;
const DIST = join(ROOT, 'dist');
const SKILLS_OUT = join(DIST, 'skills');
const AGENTS_OUT = join(DIST, 'agents');
const PROMPTS_OUT = join(DIST, 'prompts');

type Output = Readonly<{ rel: string; text: string }>;

function json(rel: string, value: unknown): Output {
  return { rel, text: `${JSON.stringify(value, undefined, JSON_INDENT)}\n` };
}

async function writeAtomic(target: string, text: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  await writeFile(temp, text);
  await rename(temp, target);
}

// Hand-written SKILL.md files of registered skills never reach dist: the generated one wins.
function skillsFilter(generated: ReadonlySet<string>): (source: string) => boolean {
  return (source) => {
    const rel = relative(SKILLS_SRC, source);
    return !generated.has(rel) && !rel.endsWith('skill.ts');
  };
}

// Mirrors $PI_CODING_AGENT_DIR. Render everything in memory first so a render error leaves dist untouched.
function renderOutputs(): readonly Output[] {
  return [
    json('settings.json', settings),
    json('keybindings.json', keybindings),
    json('pi-fff.json', piFff),
    json('subagents.json', subagents),
    json('presets.json', presets),
    json('tasks-config.json', tasksConfig),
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

async function transpile(): Promise<number> {
  const outputs = renderOutputs();
  // Only these three directories are cleared: `build` writes the rest of dist.
  await rm(SKILLS_OUT, { recursive: true, force: true });
  await rm(AGENTS_OUT, { recursive: true, force: true });
  await rm(PROMPTS_OUT, { recursive: true, force: true });
  const generated = new Set(skills.map((entry) => join(entry.dir, 'SKILL.md')));
  await cp(SKILLS_SRC, SKILLS_OUT, { recursive: true, filter: skillsFilter(generated) });
  // Without a package.json outside this repo, Node would treat the .ts scripts as CommonJS.
  await writeAtomic(join(SKILLS_OUT, 'package.json'), `${JSON.stringify({ type: 'module' })}\n`);
  for (const { rel, text } of outputs) {
    // oxlint-disable-next-line no-await-in-loop -- sequential writes keep failures easy to trace
    await writeAtomic(join(DIST, rel), text);
  }
  return outputs.length;
}

const count = await transpile();
// oxlint-disable-next-line no-console -- CLI script output
console.log(`Transpiled ${String(count)} generated files to dist`);
