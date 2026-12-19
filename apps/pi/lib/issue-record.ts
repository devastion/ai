import type { AcEntry } from './criteria.ts';
import { kebabName } from './feature-openspec.ts';
import { withoutSuggestions } from './plan.ts';
import type { StepStatus } from './plan.ts';

export function issueBranch(id: number, title: string): string {
  const slug = kebabName(title);
  return slug ? `issue/${id}-${slug}` : `issue/${id}`;
}

export function issuePath(id: number, title: string): string {
  const slug = kebabName(title);
  return `docs/issues/${slug ? `${id}-${slug}` : String(id)}.md`;
}

const criterionLine = /^(\s*[-*]\s+)(?:\[[ xX]\]\s+)?(AC-(\d+):)/u;

// Stage and integrated revision are left out so the committed file does not
// change once integration starts.
export function renderIssue(input: {
  id: number;
  title: string;
  issue: string;
  branch: string;
  baseRev: string;
  steps: ReadonlyArray<{ title: string; status: StepStatus }>;
  results: ReadonlyArray<AcEntry>;
  outcome: string;
}): string {
  const done = new Set(
    input.results
      .filter((item) => item.result === 'PASS' && item.evidence.trim())
      .map((item) => item.n),
  );
  const body = withoutSuggestions(input.issue)
    .split(/\r?\n/u)
    .map((line) =>
      line.replace(
        criterionLine,
        (_match: string, lead: string, label: string, n: string) =>
          `${lead}[${done.has(Number(n)) ? 'x' : ' '}] ${label}`,
      ),
    )
    .join('\n')
    .trim();
  const steps = input.steps.length
    ? `- Steps:\n${input.steps.map((step, index) => `  - ${index + 1}. [${step.status}] ${step.title}`).join('\n')}`
    : '- Steps: none yet';
  return `${[
    `# [#${input.id}] ${input.title}`,
    body,
    `## Execution record\n- Branch: ${input.branch}\n- Base revision: ${input.baseRev}\n${steps}`,
    input.outcome.trim() || '## Outcome and evidence\nPending.',
  ].join('\n\n')}\n`;
}
