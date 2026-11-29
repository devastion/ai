import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { code, doc, isRecord, item, ol, renderMarkdown, section, ul } from '@devastion/pi-lib';
import type { Block, ListItem } from '@devastion/pi-lib';
import { Type } from 'typebox';
import type { Static, TArray, TString } from 'typebox';

const MAX_STEPS = 30;
const MAX_SLUG = 50;
const MAX_FILE_TRIES = 1000;
const PAD = 2;

/* oxlint-disable new-cap -- TypeBox builders are capitalised functions */
function Strings(description: string): TArray<TString> {
  return Type.Array(Type.String(), { description });
}
const StepSchema = Type.Object({
  title: Type.String({ description: 'What to do in this step.' }),
  files: Type.Optional(Strings('Files this step touches.')),
  verify: Type.Optional(Type.String({ description: 'The check that proves the step worked.' })),
});
const StepsSchema = Type.Array(StepSchema, {
  minItems: 1,
  maxItems: MAX_STEPS,
  description: 'Ordered steps, one change each.',
});

export const PlanSchema = Type.Object({
  goal: Type.String({ description: 'One sentence: what the plan achieves.' }),
  steps: StepsSchema,
  risks: Type.Optional(Strings('What could go wrong.')),
  acceptance: Type.Optional(Strings('What must be true when the plan is done.')),
  questions: Type.Optional(Strings('Open questions the user should answer.')),
});
/* oxlint-enable new-cap */

export type Plan = Static<typeof PlanSchema>;

function stepItem(step: Plan['steps'][number]): ListItem {
  const details: string[] = [];
  if (step.files !== undefined && step.files.length > 0) {
    details.push(`Files: ${step.files.map((file) => code(file)).join(', ')}`);
  }
  if (step.verify !== undefined && step.verify !== '') {
    details.push(`Verify: ${step.verify}`);
  }
  return details.length === 0 ? step.title : item(step.title, ul(details));
}

function listSection(title: string, entries: readonly string[] | undefined): Block[] {
  return entries === undefined || entries.length === 0 ? [] : [section(title, ul(entries))];
}

/** The plan as Markdown: the goal, numbered steps, then risks, acceptance and open questions. */
export function renderPlanMarkdown(plan: Plan): string {
  const steps = section('Steps', ol(plan.steps.map((step) => stepItem(step))));
  const rest = [
    ...listSection('Risks', plan.risks),
    ...listSection('Acceptance', plan.acceptance),
    ...listSection('Questions', plan.questions),
  ];
  return renderMarkdown(doc(undefined, section(`Plan: ${plan.goal}`, steps, ...rest)));
}

/** Lower-case ASCII words joined by `-`, at most 50 characters; `plan` when nothing is left. */
export function slugOf(goal: string): string {
  const slug = goal
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '')
    .slice(0, MAX_SLUG)
    .replaceAll(/-+$/gu, '');
  return slug === '' ? 'plan' : slug;
}

function two(value: number): string {
  return String(value).padStart(PAD, '0');
}

/** `YYYY-MM-DD-HHmm` in local time. */
export function stamp(date: Date): string {
  const day = `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day}-${two(date.getHours())}${two(date.getMinutes())}`;
}

function isExists(error: unknown): boolean {
  return isRecord(error) && error['code'] === 'EEXIST';
}

/**
 * Writes `<cwd>/<plansDir>/<stamp>-<slug>.md` and returns its path. An existing file is never
 * overwritten: the name gets `-2`, `-3`, … until one is free (`wx` fails when it exists).
 */
export async function writePlanFile(
  cwd: string,
  plansDir: string,
  plan: Plan,
  now: Date,
): Promise<string> {
  const dir = resolve(cwd, plansDir);
  await mkdir(dir, { recursive: true });
  const base = `${stamp(now)}-${slugOf(plan.goal)}`;
  const text = renderPlanMarkdown(plan);
  for (let n = 1; n <= MAX_FILE_TRIES; n += 1) {
    const path = join(dir, `${base}${n === 1 ? '' : `-${String(n)}`}.md`);
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each try depends on the previous one failing
      await writeFile(path, text, { flag: 'wx' });
      return path;
    } catch (error: unknown) {
      if (!isExists(error)) {
        throw error;
      }
    }
  }
  throw new Error(`plan-mode: no free file name for ${base} in ${dir}`);
}
