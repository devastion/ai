import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { asRecord } from '@devastion/shared/json';

import type { StepStatus } from './plan.ts';

export type Run = (
  args: ReadonlyArray<string>,
  cwd: string,
) => Promise<{ code: number; stdout: string }>;

export interface ChangeFile {
  path: string;
  text: string;
}

export interface ChangeInput {
  name: string;
  idea: string;
  specs: string;
  design: string;
  steps: ReadonlyArray<{ title: string; status: StepStatus }>;
}

const maxNameLength = 40;
const maxNameWords = 6;

// OpenSpec change names are kebab-case. The id keeps names unique when the
// idea is empty after normalization.
export function kebabName(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')
    .split('-')
    .slice(0, maxNameWords)
    .join('-')
    .slice(0, maxNameLength)
    .replaceAll(/-$/gu, '');
}

export function changeName(idea: string, id: number): string {
  return kebabName(idea) || `feature-${id}`;
}

// Done and skipped steps are ticked so tasks.md always matches the store.
export function renderTasks(
  steps: ReadonlyArray<{ title: string; status: StepStatus }>,
): string {
  const lines = steps.map(
    (step, index) =>
      `- [${step.status === 'done' || step.status === 'skipped' ? 'x' : ' '}] 1.${index + 1} ${step.title}`,
  );
  return `## 1. Implementation\n${lines.join('\n')}\n`;
}

export function changeFiles(input: ChangeInput): Array<ChangeFile> {
  const files: Array<ChangeFile> = [];
  if (input.idea) {
    files.push({ path: 'proposal.md', text: input.idea });
  }
  if (input.specs) {
    files.push({ path: `specs/${input.name}/spec.md`, text: input.specs });
  }
  if (input.design) {
    files.push({ path: 'design.md', text: input.design });
  }
  if (input.steps.length) {
    files.push({ path: 'tasks.md', text: renderTasks(input.steps) });
  }
  return files;
}

export function writeChangeFiles(
  changeRoot: string,
  files: ReadonlyArray<ChangeFile>,
): void {
  for (const file of files) {
    const target = join(changeRoot, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${file.text.trimEnd()}\n`);
  }
}

async function runJson(
  run: Run,
  args: ReadonlyArray<string>,
  cwd: string,
): Promise<Record<string, unknown> | undefined> {
  try {
    // The CLI exits non-zero for "no root" and "invalid", but the JSON it
    // prints on stdout is the answer, so the exit code is not used here.
    const { stdout } = await run(args, cwd);
    return asRecord(JSON.parse(stdout));
  } catch {
    return undefined;
  }
}

// A root object means the project already uses OpenSpec. Without one, `new
// change` would create an openspec/ directory as a side effect.
export async function hasOpenSpecRoot(run: Run, cwd: string): Promise<boolean> {
  const listed = await runJson(run, ['list', '--json'], cwd);
  return asRecord(listed?.root) !== undefined;
}

export async function changeRootOf(
  run: Run,
  cwd: string,
  name: string,
): Promise<string | undefined> {
  const status = await runJson(
    run,
    ['status', '--change', name, '--json'],
    cwd,
  );
  return typeof status?.changeRoot === 'string' ? status.changeRoot : undefined;
}

export async function createChange(
  run: Run,
  cwd: string,
  name: string,
): Promise<boolean> {
  try {
    const { code } = await run(['new', 'change', name], cwd);
    return code === 0;
  } catch {
    return false;
  }
}

export async function changeIsValid(
  run: Run,
  cwd: string,
  name: string,
): Promise<boolean | undefined> {
  const report = await runJson(run, ['validate', name, '--json'], cwd);
  const items = Array.isArray(report?.items) ? report.items : undefined;
  if (!items) {
    return undefined;
  }
  return items.every((item) => asRecord(item)?.valid === true);
}

export async function archiveChange(
  run: Run,
  cwd: string,
  name: string,
): Promise<boolean> {
  try {
    const { code } = await run(['archive', name, '--yes'], cwd);
    return code === 0;
  } catch {
    return false;
  }
}
