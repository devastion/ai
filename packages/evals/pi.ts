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
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

import { attachPiTelemetry } from '@devastion/telemetry';
import type { Telemetry } from '@devastion/telemetry';
import {
  createAgentSession,
  createExtensionRuntime,
  createReadToolDefinition,
  DefaultResourceLoader,
  defineTool,
  loadSkillsFromDir,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import type {
  ModelRuntime,
  ResourceLoader,
  Skill as PiSkill,
} from '@earendil-works/pi-coding-agent';
import type { Context } from '@opentelemetry/api';

import type { Skill } from './fixtures.ts';

export type StagedSkill = {
  skill: PiSkill;
  text: string;
  references: ReadonlyArray<string>;
  assets: ReadonlyArray<string>;
};

function stageFile(source: string, dest: string): void {
  if (!lstatSync(source).isFile()) {
    throw new Error(`Not a regular fixture file: ${source}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, readFileSync(source), { flag: 'wx', mode: 0o600 });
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

export function stageSkills(specs: ReadonlyArray<Skill>) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'pi-skill-evals-'));
  const close = () => rmSync(root, { force: true, recursive: true });
  try {
    const cwd = join(root, 'workspace');
    const agentDir = join(root, 'agent');
    mkdirSync(cwd);
    mkdirSync(agentDir);
    const skills = new Map(
      specs.map(({ name, dir }) => {
        const dest = join(cwd, 'skills', name);
        stageFile(join(dir, 'SKILL.md'), join(dest, 'SKILL.md'));
        const {
          skills: [skill],
          diagnostics,
        } = loadSkillsFromDir({ dir: dest, source: 'evals' });
        if (
          !skill ||
          skill.name !== name ||
          diagnostics.length ||
          skill.disableModelInvocation
        ) {
          throw new Error(
            `Not an automatically invocable Pi skill: ${join(dir, 'SKILL.md')}`,
          );
        }
        return [
          name,
          {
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
    return { cwd, agentDir, skills, close };
  } catch (error) {
    close();
    throw error;
  }
}

export type Workspace = ReturnType<typeof stageSkills>;
export type Model = NonNullable<ReturnType<ModelRuntime['getModel']>>;
export type SessionInput = {
  cwd: string;
  skills?: Array<PiSkill>;
  files?: Array<string>;
  instruction?: string;
};

function manifestRead(
  cwd: string,
  files: ReadonlyArray<string>,
  reads: Set<string>,
) {
  const manifest = new Set(files);
  function check(path: string) {
    const resolved = resolve(cwd, path);
    const within = relative(cwd, resolved);
    if (
      !within ||
      within.startsWith('..') ||
      !manifest.has(resolved) ||
      realpathSync(resolved) !== resolved
    ) {
      throw new Error('This file is not an allowed eval fixture');
    }
    return resolved;
  }
  const tool = createReadToolDefinition(cwd, {
    operations: {
      access: (path) =>
        Promise.resolve().then(() => {
          check(path);
          return undefined;
        }),
      readFile: (path) => readFile(check(path)),
    },
  });
  const execute: typeof tool.execute = async (
    id,
    params,
    signal,
    onUpdate,
    context,
  ) => {
    const path = check(params.path);
    const result = await tool.execute(
      id,
      { ...params, path },
      signal,
      onUpdate,
      context,
    );
    reads.add(path);
    return result;
  };
  return defineTool({ ...tool, execute });
}

export type EvalTelemetry = { telemetry: Telemetry; parent: Context };

export async function isolatedSession(
  workspace: Workspace,
  runtime: ModelRuntime,
  model: Model,
  input: SessionInput,
  tracing?: EvalTelemetry,
) {
  const reads = new Set<string>();
  const settingsManager = SettingsManager.inMemory({
    compaction: { enabled: false },
    retry: { enabled: false },
    cacheWarming: 'off',
  });
  let closeTelemetry: (() => void) | undefined;
  let extensions: ReturnType<ResourceLoader['getExtensions']> | undefined;
  if (tracing) {
    try {
      const loader = new DefaultResourceLoader({
        cwd: input.cwd,
        agentDir: workspace.agentDir,
        settingsManager,
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
        extensionFactories: [
          (pi) => {
            closeTelemetry = attachPiTelemetry(
              pi,
              tracing.telemetry,
              tracing.parent,
            );
          },
        ],
      });
      await loader.reload({
        resolveProjectTrust: () => Promise.resolve(false),
      });
      extensions = loader.getExtensions();
    } catch {
      closeTelemetry?.();
      closeTelemetry = undefined;
    }
  }
  const resourceLoader: ResourceLoader = {
    getExtensions: () =>
      extensions ?? {
        extensions: [],
        errors: [],
        runtime: createExtensionRuntime(),
      },
    getSkills: () => ({ skills: input.skills ?? [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => undefined,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => (input.instruction ? [input.instruction] : []),
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
  const { session } = await createAgentSession({
    cwd: input.cwd,
    agentDir: workspace.agentDir,
    modelRuntime: runtime,
    model,
    thinkingLevel: 'off',
    resourceLoader,
    settingsManager,
    sessionManager: SessionManager.inMemory(input.cwd),
    tools: input.files ? ['read'] : [],
    customTools: input.files
      ? [manifestRead(input.cwd, input.files, reads)]
      : [],
  });
  if (extensions) {
    try {
      await session.bindExtensions({});
    } catch {
      closeTelemetry?.();
      closeTelemetry = undefined;
    }
  }
  return { session, reads, closeTelemetry };
}
