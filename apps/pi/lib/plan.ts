import { asRecord } from '@devastion/shared/json';

export type StepStatus = 'pending' | 'active' | 'done' | 'blocked' | 'skipped';

export interface PlanSnapshot {
  goal: string;
  text: string;
  savedAt: string;
}

export const snapshotType = 'plan-snapshot';
export const maxSteps = 50;
const maxSuggestions = 3;
const maxLabel = 80;
const maxText = 100_000;

const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/u;

function section(text: string, title: RegExp): Array<string> {
  const lines = text.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    title.test(heading.exec(line)?.[1] ?? ''),
  );
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => heading.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

function plain(value: string): string {
  return value
    .replaceAll(/[*_`]/gu, '')
    .replaceAll(/\p{Cc}|\p{Bidi_Control}|\p{Zl}|\p{Zp}/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

export function extractSteps(text: string): Array<string> {
  return section(text, /^(?:implementation\s+)?steps?$/iu)
    .flatMap((line) => /^\s*\d+[.)]\s+(.+)$/u.exec(line)?.[1] ?? [])
    .map((step) => plain(step).slice(0, 200))
    .filter(Boolean)
    .slice(0, maxSteps);
}

export function extractSuggestions(
  text: string,
  reserved: ReadonlyArray<string> = [],
): Array<string> {
  const taken = new Set(reserved.map((label) => label.toLowerCase()));
  const found: Array<string> = [];
  for (const line of section(text, /^next\s+options?$/iu)) {
    const item = /^\s*[-*]\s+(.+)$/u.exec(line)?.[1];
    const label = item ? plain(item) : '';
    if (!label || label.length > maxLabel || taken.has(label.toLowerCase())) {
      continue;
    }
    taken.add(label.toLowerCase());
    found.push(label);
  }
  return found.slice(0, maxSuggestions);
}

export function withoutSuggestions(text: string): string {
  const lines = text.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    /^next\s+options?$/iu.test(heading.exec(line)?.[1] ?? ''),
  );
  if (start === -1) {
    return text.trimEnd();
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => heading.test(line));
  return [...lines.slice(0, start), ...(end === -1 ? [] : rest.slice(end))]
    .join('\n')
    .trimEnd();
}

const markers = /\[(ACTIVE|DONE|BLOCKED|SKIPPED):(\d{1,3})\]/gu;
const byMarker = new Map<string, StepStatus>([
  ['ACTIVE', 'active'],
  ['DONE', 'done'],
  ['BLOCKED', 'blocked'],
  ['SKIPPED', 'skipped'],
]);

export function applyMarkers(
  statuses: ReadonlyArray<StepStatus>,
  text: string,
): Array<StepStatus> {
  const next = [...statuses];
  for (const [, kind, id] of text.matchAll(markers)) {
    const index = Number(id) - 1;
    const status = byMarker.get(kind ?? '');
    if (status && index >= 0 && index < next.length) {
      next[index] = status;
    }
  }
  return next;
}

const glyph: Record<StepStatus, string> = {
  pending: '○',
  active: '●',
  done: '✓',
  blocked: '!',
  skipped: '–',
};

export function progressLines(
  steps: ReadonlyArray<string>,
  statuses: ReadonlyArray<StepStatus>,
): Array<string> {
  const finished = statuses.filter((s) => s === 'done').length;
  return [
    `Implementing · ${finished}/${steps.length}`,
    ...steps.map((step, i) => `${glyph[statuses[i] ?? 'pending']} ${step}`),
  ];
}

export function isFinished(statuses: ReadonlyArray<StepStatus>): boolean {
  return statuses.every((s) => s === 'done' || s === 'skipped');
}

export function summary(statuses: ReadonlyArray<StepStatus>): string {
  const count = (status: StepStatus) =>
    statuses.filter((s) => s === status).length;
  return `${count('done')} done · ${count('skipped')} skipped · ${count('blocked')} blocked · ${count('pending') + count('active')} remaining`;
}

export function planMarkdown(goal: string, text: string): string {
  const title = plain(goal).slice(0, 120) || 'Plan';
  return `# ${title}\n\n${withoutSuggestions(text)}`;
}

export function slug(goal: string): string {
  const value = goal
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')
    .slice(0, 40)
    .replaceAll(/-$/gu, '');
  return `plan-${value || 'draft'}.md`;
}

export function parseSnapshot(data: unknown): PlanSnapshot | undefined {
  const record = asRecord(data);
  if (!record) {
    return undefined;
  }
  const { goal, text, savedAt } = record;
  return typeof goal === 'string' &&
    typeof text === 'string' &&
    typeof savedAt === 'string' &&
    text.length <= maxText
    ? { goal, text, savedAt }
    : undefined;
}

export const planInstructions = `[PLAN MODE ACTIVE]
Plan the smallest complete change. Use only the built-in read, grep, find and ls tools; every other tool call is blocked. Do not implement or run checks.

Inspect entry points, callers, existing facilities and project instructions. For product-facing work, use the supplied product brief or applicable product-direction documents in the explicitly selected product directory; missing documents do not block planning. Distinguish requirements from recommendations and surface conflicts. Do not guess monorepo scope. Ask in chat only about ambiguities that would change the design, and then omit the Steps section.

Finish with these Markdown sections:
## Steps
Numbered, ordered steps. Each names its owning files, an observable acceptance criterion and its rollback boundary.
## Optional follow-ups
Work that is not required.
## Next options
Up to three bullets of at most 80 characters naming useful read-only explorations specific to this plan.`;

export function executionInstructions(
  steps: ReadonlyArray<string>,
  statuses: ReadonlyArray<StepStatus>,
): string {
  return `[PLAN EXECUTION]
Implement the approved plan in order. Existing safeguards and approvals still apply. Report progress with markers on their own: [ACTIVE:n] when starting step n, [DONE:n] only after its acceptance criterion is verified, [BLOCKED:n] or [SKIPPED:n] with a reason. Never mark a step done because a file changed.

${steps.map((step, i) => `${i + 1}. [${statuses[i] ?? 'pending'}] ${step}`).join('\n')}`;
}
