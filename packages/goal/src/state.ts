import { createHash } from 'node:crypto';

export const OBJECTIVE_MAX_CHARS = 4000;

const TOKENS_FLAG = /^--tokens(?:\s+(\S+))?(?:\s+|$)/;
const TOKEN_COUNT = /^(\d+(?:\.\d+)?)([km])?$/i;

export type GoalStatus =
  | 'active'
  | 'paused'
  | 'complete'
  | 'blocked'
  | 'limited';

export interface Goal {
  id: string;
  objective: string;
  status: GoalStatus;
  tokenBudget?: number;
  tokensUsed: number;
  autoTurns: number;
  noProgress: number;
  lastFingerprint?: string | undefined;
  note?: string;
}

export interface Limits {
  maxAutoTurns: number;
  noProgressTurns: number;
}

export interface Boundary {
  outcome: 'completed' | 'aborted' | 'error';
  pending: boolean;
  toolsActive: boolean;
  reply: { text: string; usedTools: boolean };
  error?: string;
}

export interface BoundaryDecision {
  goal: Goal;
  continue: boolean;
  notice?: string;
}

export type StartRequest =
  | { objective: string; tokenBudget?: number }
  | { error: string };

export function startGoal(
  objective: string,
  id: string,
  tokenBudget?: number,
): Goal {
  return {
    id,
    objective,
    status: 'active',
    tokensUsed: 0,
    autoTurns: 0,
    noProgress: 0,
    ...(tokenBudget !== undefined && { tokenBudget }),
  };
}

function unitScale(unit: string | undefined): number {
  switch (unit?.toLowerCase()) {
    case 'k':
      return 1000;
    case 'm':
      return 1_000_000;
    default:
      return 1;
  }
}

function parseTokens(value: string): number | undefined {
  const match = TOKEN_COUNT.exec(value);
  if (match === null) {
    return undefined;
  }
  const [, count = '', unit] = match;
  const tokens = Math.round(Number(count) * unitScale(unit));
  return tokens > 0 ? tokens : undefined;
}

export function parseStart(args: string): StartRequest {
  const text = args.trim();
  const flag = TOKENS_FLAG.exec(text);
  const objective = flag === null ? text : text.slice(flag[0].length).trim();
  let tokenBudget: number | undefined;
  if (flag !== null) {
    tokenBudget = parseTokens(flag[1] ?? '');
    if (tokenBudget === undefined) {
      return {
        error: '--tokens needs a positive number such as 200k or 1.5m.',
      };
    }
  }
  if (objective === '') {
    return { error: 'Give the goal an objective: /goal <objective>.' };
  }
  if (objective.length > OBJECTIVE_MAX_CHARS) {
    return {
      error: `The objective is longer than ${OBJECTIVE_MAX_CHARS} characters. Write it in a file and give the goal a reference to that file.`,
    };
  }
  return tokenBudget === undefined ? { objective } : { objective, tokenBudget };
}

export function addTokens(goal: Goal, tokens: number): Goal {
  return { ...goal, tokensUsed: goal.tokensUsed + tokens };
}

function pause(goal: Goal, notice: string): BoundaryDecision {
  return { goal: { ...goal, status: 'paused' }, continue: false, notice };
}

export function atBoundary(
  goal: Goal,
  boundary: Boundary,
  limits: Limits,
): BoundaryDecision {
  if (goal.status !== 'active') {
    return { goal, continue: false };
  }
  if (boundary.outcome === 'error') {
    return pause(
      goal,
      `Goal paused after an error: ${boundary.error ?? 'the run failed'} (/goal resume)`,
    );
  }
  if (boundary.outcome === 'aborted') {
    return { goal, continue: false };
  }
  if (goal.tokenBudget !== undefined && goal.tokensUsed >= goal.tokenBudget) {
    return {
      goal: { ...goal, status: 'limited' },
      continue: false,
      notice: `Goal stopped: the ${formatTokens(goal.tokenBudget)} token budget is used up.`,
    };
  }
  if (boundary.pending || !boundary.toolsActive) {
    return { goal, continue: false };
  }
  const current = boundary.reply.usedTools
    ? undefined
    : fingerprint(boundary.reply.text);
  const noProgress =
    current !== undefined && current === goal.lastFingerprint
      ? goal.noProgress + 1
      : 0;
  const next: Goal = { ...goal, noProgress, lastFingerprint: current };
  if (noProgress >= limits.noProgressTurns) {
    return pause(
      next,
      `Goal paused: ${noProgress + 1} identical replies in a row without a tool call (/goal resume)`,
    );
  }
  if (next.autoTurns >= limits.maxAutoTurns) {
    return pause(
      next,
      `Goal paused after ${next.autoTurns} automatic turns (/goal resume)`,
    );
  }
  return {
    goal: { ...next, autoTurns: next.autoTurns + 1 },
    continue: true,
  };
}

export function onUserMessage(goal: Goal): Goal {
  return goal.status === 'active'
    ? { ...goal, autoTurns: 0, noProgress: 0 }
    : goal;
}

export function onAbort(goal: Goal): Goal {
  return goal.status === 'active' ? { ...goal, status: 'paused' } : goal;
}

export function finish(
  goal: Goal,
  status: 'complete' | 'blocked',
  note: string,
): Goal {
  return goal.status === 'active' ? { ...goal, status, note } : goal;
}

export function fingerprint(text: string): string {
  const normal = text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/\s+/g, ' ')
    .trim();
  return createHash('sha256').update(normal).digest('hex');
}

function formatTokens(count: number): string {
  if (count >= 1_000_000) {
    return `${Number((count / 1_000_000).toFixed(1))}m`;
  }
  if (count >= 1000) {
    return `${Math.round(count / 1000)}k`;
  }
  return `${count}`;
}

export function continuationPrompt(goal: Goal, limits: Limits): string {
  const used = formatTokens(goal.tokensUsed);
  const tokens =
    goal.tokenBudget === undefined
      ? used
      : `${used} of ${formatTokens(goal.tokenBudget)}`;
  return [
    `Goal (automatic turn ${goal.autoTurns} of ${limits.maxAutoTurns}): ${goal.objective}`,
    `Tokens used: ${tokens}.`,
    '',
    'Keep working toward the goal. When every part of the objective is met, call goal_complete with a summary of the evidence for each part. When progress needs the user, call goal_blocked with the reason and what the user must do.',
  ].join('\n');
}

export function statusText(
  goal: Goal | undefined,
  limits: Limits,
): string | undefined {
  if (goal === undefined) {
    return undefined;
  }
  if (goal.status === 'paused') {
    return 'goal paused';
  }
  if (goal.status !== 'active') {
    return undefined;
  }
  const budget =
    goal.tokenBudget === undefined ? '' : `/${formatTokens(goal.tokenBudget)}`;
  return `goal · ${goal.autoTurns}/${limits.maxAutoTurns} turns · ${formatTokens(goal.tokensUsed)}${budget} tokens`;
}
