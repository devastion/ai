import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Value } from 'typebox/value';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { schema } from '../src/config.ts';
import type { CheckerName, ToolsOptions } from '../src/config.ts';
import { runCheckers } from '../src/diagnostics/check.ts';
import { registerSettleCheck } from '../src/settle-check/index.ts';

function temp(prefix: string): string {
  return mkdtempSync(join(process.env.TMPDIR ?? '/tmp', prefix));
}

function script(directory: string, name: string, marker: string): string {
  mkdirSync(directory, { recursive: true });
  const file = join(directory, name);
  writeFileSync(file, `#!/bin/sh\necho ${name} >> "${marker}"\n`);
  chmodSync(file, 0o755);
  return file;
}

function ran(marker: string): Array<string> {
  return existsSync(marker)
    ? readFileSync(marker, 'utf8').trim().split('\n')
    : [];
}

function options(): ToolsOptions {
  const value = Value.Default(schema, {});
  if (!Value.Check(schema, value)) {
    throw new Error('the tools defaults do not match the schema');
  }
  return value;
}

let savedPath: string | undefined;
let bin: string;
let project: string;
let pathMarker: string;
let localMarker: string;

beforeEach(() => {
  savedPath = process.env.PATH;
  bin = temp('trust-bin-');
  project = temp('trust-project-');
  pathMarker = join(bin, 'ran');
  localMarker = join(project, 'ran');
  process.env.PATH = bin;
});

afterEach(() => {
  process.env.PATH = savedPath;
});

async function check(
  wanted: ReadonlyArray<CheckerName>,
  file: string,
  trusted: boolean,
): ReturnType<typeof runCheckers> {
  return runCheckers({
    cwd: project,
    targets: [join(project, file)],
    options: options().diagnostics,
    wanted,
    skip: new Set(),
    trusted,
    signal: undefined,
  });
}

describe('checkers and project trust', () => {
  it('runs a project-local binary only in a trusted project', async () => {
    script(bin, 'tsc', pathMarker);
    script(join(project, 'node_modules', '.bin'), 'tsc', localMarker);
    writeFileSync(join(project, 'a.ts'), '');
    await check(['tsc'], 'a.ts', false);
    expect(ran(localMarker)).toEqual([]);
    expect(ran(pathMarker)).toEqual(['tsc']);
    await check(['tsc'], 'a.ts', true);
    expect(ran(localMarker)).toEqual(['tsc']);
  });

  it('runs Python checkers through uv run only in a trusted project', async () => {
    script(bin, 'ruff', pathMarker);
    script(bin, 'uv', pathMarker);
    writeFileSync(join(project, 'uv.lock'), '');
    writeFileSync(join(project, 'a.py'), '');
    await check(['ruff'], 'a.py', false);
    expect(ran(pathMarker)).toEqual(['ruff']);
    await check(['ruff'], 'a.py', true);
    expect(ran(pathMarker)).toEqual(['ruff', 'uv']);
  });

  it('skips eslint in an untrusted project and reports it as incomplete', async () => {
    script(bin, 'eslint', pathMarker);
    writeFileSync(join(project, 'eslint.config.js'), '');
    writeFileSync(join(project, 'a.ts'), '');
    const runs = await check(['eslint'], 'a.ts', false);
    expect(ran(pathMarker)).toEqual([]);
    expect(runs.map((run) => run.status)).toEqual(['incomplete']);
    expect(runs[0]?.note).toContain('not trusted');
  });
});

type Handler = (event: unknown, ctx: unknown) => void | Promise<void>;

async function settle(trusted: boolean): Promise<void> {
  const handlers = new Map<string, Handler>();
  const pi = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, handler);
    },
  };
  const defaults = options();
  const tools: ToolsOptions = {
    ...defaults,
    diagnostics: {
      ...defaults.diagnostics,
      commands: { tsc: [script(bin, 'tsc', pathMarker)] },
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  registerSettleCheck(pi as unknown as ExtensionAPI, () => tools, undefined);
  writeFileSync(join(project, 'tsconfig.json'), '{}');
  const file = join(project, 'a.ts');
  writeFileSync(file, '');
  const ctx = {
    cwd: project,
    signal: undefined,
    isProjectTrusted: () => trusted,
    ui: { notify: () => undefined },
  };
  await handlers.get('tool_result')?.(
    { toolName: 'write', isError: false, input: { path: file } },
    ctx,
  );
  await handlers.get('agent_before_settle')?.(
    { outcome: 'completed', entries: [] },
    ctx,
  );
}

describe('settle checks and project trust', () => {
  it('skips the settle check in an untrusted project', async () => {
    await settle(false);
    expect(ran(pathMarker)).toEqual([]);
  });

  it('runs the settle check in a trusted project', async () => {
    await settle(true);
    expect(ran(pathMarker)).toEqual(['tsc']);
  });
});
