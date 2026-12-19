import type { Kind } from './feature-store.ts';
import { readOnlyToolNames } from './router-logic.ts';

export const stages = [
  'idea',
  'specs',
  'spec_review',
  'proposal',
  'plan',
  'implement',
  'verify',
  'followups',
  'done',
  'issue',
  'isolate',
  'feedback',
  'integrate',
] as const;

export type Stage = (typeof stages)[number];

export type Event = 'accept' | 'start' | 'fix' | 'revise' | 'finish';

// Which router phase pin a stage runs under. `plan` keeps router/auto on the
// strong model and read-only; `implement` pins the cheap model with full tools.
export type RouterPin = 'plan' | 'implement' | 'release';

export interface StageSpec {
  readonly label: string;
  readonly pin: RouterPin;
  readonly readOnly: boolean;
  readonly artifact: string | undefined;
}

export const stageSpecs: Readonly<Record<Stage, StageSpec>> = {
  idea: {
    label: 'Idea',
    pin: 'plan',
    readOnly: true,
    artifact: 'idea',
  },
  specs: {
    label: 'Specs',
    pin: 'plan',
    readOnly: true,
    artifact: 'specs',
  },
  spec_review: {
    label: 'Spec review',
    pin: 'plan',
    readOnly: true,
    artifact: 'specs',
  },
  proposal: {
    label: 'Proposal',
    pin: 'plan',
    readOnly: true,
    artifact: 'proposal',
  },
  plan: {
    label: 'Plan',
    pin: 'plan',
    readOnly: true,
    artifact: 'plan',
  },
  implement: {
    label: 'Implement',
    pin: 'implement',
    readOnly: false,
    artifact: undefined,
  },
  verify: {
    label: 'Verify',
    pin: 'plan',
    readOnly: true,
    artifact: 'verify',
  },
  followups: {
    label: 'Follow-ups',
    pin: 'release',
    readOnly: false,
    artifact: undefined,
  },
  done: {
    label: 'Done',
    pin: 'release',
    readOnly: false,
    artifact: undefined,
  },
  issue: { label: 'Issue', pin: 'plan', readOnly: true, artifact: 'issue' },
  // Pi runs git itself in this stage; the model gets no tools.
  isolate: {
    label: 'Isolate',
    pin: 'release',
    readOnly: true,
    artifact: undefined,
  },
  feedback: {
    label: 'Feedback',
    pin: 'plan',
    readOnly: true,
    artifact: 'outcome',
  },
  integrate: {
    label: 'Integrate',
    pin: 'implement',
    readOnly: false,
    artifact: undefined,
  },
};

// Refinement stays in the current stage. A verify fix adds steps and goes
// straight to implement; a blocked step goes back to the strong model's plan.
const transitions: Partial<Record<Stage, Partial<Record<Event, Stage>>>> = {
  idea: { accept: 'specs' },
  specs: { accept: 'spec_review' },
  spec_review: { accept: 'proposal' },
  proposal: { accept: 'plan' },
  plan: { start: 'implement' },
  implement: { accept: 'verify', revise: 'plan' },
  verify: { accept: 'followups', fix: 'implement' },
  followups: { finish: 'done' },
};

// Issues skip specs, review and proposal, isolate into a worktree before
// planning, and feed back before integrating.
const issueTransitions: Partial<Record<Stage, Partial<Record<Event, Stage>>>> =
  {
    issue: { accept: 'isolate' },
    isolate: { start: 'plan' },
    plan: { start: 'implement' },
    implement: { accept: 'verify', revise: 'plan' },
    verify: { accept: 'feedback', fix: 'implement' },
    feedback: { accept: 'integrate' },
    integrate: { finish: 'done', fix: 'implement' },
  };

// A plan with no steps must not reach implementation; the caller passes the
// number of steps it extracted from the accepted plan.
export function transition(
  kind: Kind,
  stage: Stage,
  event: Event,
  steps = 0,
): Stage | undefined {
  if (stage === 'plan' && event === 'start' && steps === 0) {
    return undefined;
  }
  return (kind === 'issue' ? issueTransitions : transitions)[stage]?.[event];
}

export type FeatureCommand =
  | { kind: 'start' }
  | { kind: 'idea'; text: string }
  | { kind: 'list' }
  | { kind: 'resume' | 'implement' | 'archive' | 'delete'; id?: number };

const subcommand = /^(list|implement|archive|delete|resume)(?:\s+#(\d+))?$/u;

// Anything that is not exactly a subcommand, optionally with #N, is an idea.
export function parseFeatureArgs(args: string): FeatureCommand {
  const text = args.trim();
  if (!text) {
    return { kind: 'start' };
  }
  const match = subcommand.exec(text);
  if (!match) {
    return { kind: 'idea', text };
  }
  const [, name = '', digits] = match;
  const id = digits === undefined ? undefined : Number(digits);
  switch (name) {
    case 'list':
      return digits === undefined ? { kind: 'list' } : { kind: 'idea', text };
    case 'resume':
      return { kind: 'resume', id };
    case 'implement':
      return { kind: 'implement', id };
    case 'archive':
      return { kind: 'archive', id };
    case 'delete':
      return { kind: 'delete', id };
    default:
      return { kind: 'idea', text };
  }
}

export type IssueCommand =
  | { kind: 'start' }
  | { kind: 'idea'; text: string }
  | { kind: 'list' }
  | { kind: 'resume' | 'implement' | 'cancel' | 'delete'; id?: number };

const issueSubcommand =
  /^(list|implement|cancel|delete|resume)(?:\s+#(\d+))?$/u;

// Same rule as parseFeatureArgs: anything that is not exactly a subcommand,
// optionally with #N, is a description.
export function parseIssueArgs(args: string): IssueCommand {
  const text = args.trim();
  if (!text) {
    return { kind: 'start' };
  }
  const match = issueSubcommand.exec(text);
  if (!match) {
    return { kind: 'idea', text };
  }
  const [, name = '', digits] = match;
  const id = digits === undefined ? undefined : Number(digits);
  switch (name) {
    case 'list':
      return digits === undefined ? { kind: 'list' } : { kind: 'idea', text };
    case 'resume':
    case 'implement':
    case 'cancel':
    case 'delete':
      return { kind: name, id };
    default:
      return { kind: 'idea', text };
  }
}

export function isStage(value: string): value is Stage {
  return (stages as ReadonlyArray<string>).includes(value);
}

export function extractFollowups(text: string): Array<string> {
  const lines = text.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    /^#{1,6}\s+optional\s+follow-?ups?\s*$/iu.test(line.trim()),
  );
  if (start === -1) {
    return [];
  }
  const found: Array<string> = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/u.test(line)) {
      break;
    }
    const item = /^\s*(?:[-*]|\d+[.)])\s+(.+)$/u.exec(line)?.[1];
    const label = item?.replaceAll(/[*_`]/gu, '').trim().slice(0, 200);
    if (label) {
      found.push(label);
    }
  }
  return found.slice(0, 8);
}

export interface StagePromptInput {
  idea: string;
  specs?: string;
  proposal?: string;
  openspec: boolean;
  // Recorded acceptance results, set only when the record requires evidence.
  results?: string;
  kind?: Kind;
  issue?: string;
}

const planFormat = `Write the plan so a smaller model can execute it without making decisions. Use exactly these sections:

## Context
What the change does, why, and the facts an implementer must know. Cite path:line for every claim about existing code.

## Conventions
Project rules that apply: formatter, lint and test commands, naming, import style, what must not be edited (generated output, lockfiles).

## Steps
A numbered list of short step titles, one per line, in execution order. Each title is a single sentence with no markdown.

## Step details
For every step, a block headed "### N. <title>" containing:
- Files: exact paths, with "new" or "edit" for each.
- Edits: for each edit, the exact existing text (old) and the exact replacement (new) in fenced code blocks, or the full text of a new file. Do not say "update as needed".
- Check: the exact command to run and the exact output or behavior that proves the step works.
- If it fails: the one most likely cause and the one fix to try. Stop and report after that.
- Do not: the tempting shortcuts that would break the step.
- Rollback: the files to restore.

## Definition of done
A numbered list of observable checks. The last step runs the full project checks: typecheck, tests and lint, with exact commands.`;

const specFormat = (openspec: boolean) =>
  openspec
    ? `Write specs in OpenSpec delta format under a capability path such as specs/<capability>/spec.md:
## ADDED Requirements
### Requirement: <name>
The system SHALL ...
#### Scenario: <name>
- **WHEN** ...
- **THEN** ...
Use ## MODIFIED Requirements or ## REMOVED Requirements only for existing behavior, quoting the full old requirement.`
    : `Write numbered requirements R1, R2, ... Each has a Given/When/Then scenario, the edge cases it covers, and an explicit non-goal list at the end.`;

const readOnlyNote = `You are in read-only planning. Use only these tools: ${readOnlyToolNames.join(', ')}. Do not edit files or run checks.`;

export function stagePrompt(
  stage: Stage,
  input: StagePromptInput,
): string | undefined {
  switch (stage) {
    case 'idea':
      return `${readOnlyNote}

Think through this idea and polish it. Inspect the code it touches. Output:
## Problem
## Users and outcome
## Scope
## Non-goals
## Open questions
List only questions whose answers would change the design. Ask them in chat, not in a file.
## Next options
Up to three bullets, each at most 80 characters, naming a read-only exploration.

Idea:
${input.idea}`;
    case 'specs':
      return `${readOnlyNote}

Write the specs for the accepted idea.
${specFormat(input.openspec)}

Idea:
${input.idea}`;
    case 'spec_review':
      return `${readOnlyNote}

Review the specs below. Use the critic findings supplied in the conversation. Revise the specs to fix every ambiguity, missing edge case or untestable requirement. Print the full revised specs, then list each change in one line.

Specs:
${input.specs ?? ''}`;
    case 'proposal':
      return `${readOnlyNote}

Propose the smallest complete design for these specs. Name the owning modules, the rollout order and the rollback boundary for each step. Verify every architect claim against the code before relying on it.

## Design
## Affected files
## Rollout order
## Rollback boundaries
## Optional follow-ups
Work that is not required by the specs.
## Next options
Up to three bullets, each at most 80 characters.

Specs:
${input.specs ?? ''}`;
    case 'plan':
      if (input.kind === 'issue') {
        return `${readOnlyNote}

Write the detailed plan for the accepted issue. Every acceptance criterion needs a step whose Check runs it. ${planFormat}

Issue:
${input.issue ?? ''}`;
      }
      return `${readOnlyNote}

Write the detailed plan for the accepted proposal. ${planFormat}

Proposal:
${input.proposal ?? ''}

Specs:
${input.specs ?? ''}`;
    case 'verify':
      if (input.results) {
        return `Verify the implementation from the recorded check results. Use the verifier and reviewer findings supplied in the conversation as background. Do not edit files.

Recorded results (from checks run during implementation):
${input.results}

Report one line per criterion: "AC-n PASS", "AC-n FAIL" or "AC-n MISSING". A criterion without a recorded PASS is MISSING. For each FAIL or MISSING line, add the fix in the plan's format: a "## Steps" numbered list with one short title per fix, and a "## Step details" block per fix with files, exact edits, check and rollback. Then finish with the header "## Verdict" containing either "ACCEPT" or "FIX"; use ACCEPT only when every criterion is PASS.

Specs:
${input.specs ?? ''}`;
      }
      return `Verify the implementation against the specs. Use the verifier and reviewer findings supplied in the conversation. Do not edit files.

For each requirement report PASS or FAIL with path:line evidence. For each FAIL, add the fix in the plan's format: a "## Steps" numbered list with one short title per fix, and a "## Step details" block per fix with files, exact edits, check and rollback. Then finish with the header "## Verdict" containing either "ACCEPT" or "FIX"; use ACCEPT only when there are no FAIL results.

Specs:
${input.specs ?? ''}`;
    case 'issue':
      return `${readOnlyNote}

Turn this request into an issue that can be executed and verified. Inspect the code it touches and cite path:line. Keep it small enough to finish on one branch. Output exactly these sections:
## Intent
Problem, desired outcome and why it matters.
## Context
Relevant files, specifications, decisions and dependencies.
## Scope and constraints
What may change, what is out of scope, and which actions require approval.
## Acceptance criteria
One line per criterion, numbered from 1 without gaps: "- [ ] AC-1: <observable condition>".
## Verification plan
For each criterion, the exact command or check that proves it.
## Checks
One line per criterion that has an automated check: "- AC-n: \`<exact shell command>\`". Pi runs these commands itself after the work, so each must run non-interactively from the repository root.
## Next options
Up to three bullets, each at most 80 characters, naming a read-only exploration.
Ask questions whose answers would change the issue in chat, not in a file.

Request:
${input.idea}`;
    case 'feedback':
      return `${readOnlyNote}

Close the loop on this issue. Output exactly these sections:
## Outcome and evidence
The result of each acceptance criterion with its recorded evidence, the decisions made and why, and limitations.
### Optional follow-ups
Bullets naming follow-up issues, or the word None.
## Knowledge updates
Zero or more fenced \`\`\`diff blocks, each a unified diff with "--- a/<path>" and "+++ b/<path>" headers that changes only AGENTS.md or docs/decisions/<name>.md. Propose at most two durable conventions or decisions that help future work. Write None when nothing qualifies.

Issue:
${input.issue ?? ''}

Recorded results:
${input.results ?? 'none'}`;
    case 'integrate':
      return `Run each command in the Checks section of the issue exactly as written, with bash, on the current commit. Run every check with bash in this turn and, after each, emit \`[AC:n:PASS] <command> → <result>\` or \`[AC:n:FAIL] <command> → <result>\` on its own line. Do not edit files or commit.

Issue:
${input.issue ?? ''}`;
    case 'isolate':
    case 'implement':
    case 'followups':
    case 'done':
      return undefined;
  }
}
