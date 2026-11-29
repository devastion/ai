// oxlint-disable max-dependencies -- the registry imports every prompt
import type { Doc } from '@devastion/pi-lib';

import { critiquePrompt } from './prompts/analysis/critique.ts';
import { designPrompt } from './prompts/analysis/design.ts';
import { planPrompt } from './prompts/analysis/plan.ts';
import { researchPrompt } from './prompts/analysis/research.ts';
import { debugPrompt } from './prompts/code/debug.ts';
import { explainPrompt } from './prompts/code/explain.ts';
import { implementPrompt } from './prompts/code/implement.ts';
import { simplifyPrompt } from './prompts/code/simplify.ts';
import { testPrompt } from './prompts/code/test.ts';
import { docsPrompt } from './prompts/docs/docs.ts';
import { reportPrompt } from './prompts/docs/report.ts';
import { commitPrompt } from './prompts/git/commit.ts';
import { prPrompt } from './prompts/git/pr.ts';
import { logsPrompt } from './prompts/ops/logs.ts';
import { reviewPrompt } from './prompts/review/review.ts';
import { securityPrompt } from './prompts/security/security.ts';

export type PromptEntry = Readonly<{ name: string; doc: Doc }>;

/** Prompt templates whose `.md` is generated. `name` is the slash command and the file name in `dist/prompts`. */
export const prompts: readonly PromptEntry[] = [
  { name: 'critique', doc: critiquePrompt },
  { name: 'design', doc: designPrompt },
  { name: 'plan', doc: planPrompt },
  { name: 'research', doc: researchPrompt },
  { name: 'debug', doc: debugPrompt },
  { name: 'explain', doc: explainPrompt },
  { name: 'implement', doc: implementPrompt },
  { name: 'simplify', doc: simplifyPrompt },
  { name: 'test', doc: testPrompt },
  { name: 'docs', doc: docsPrompt },
  { name: 'report', doc: reportPrompt },
  { name: 'commit', doc: commitPrompt },
  { name: 'pr', doc: prPrompt },
  { name: 'logs', doc: logsPrompt },
  { name: 'review', doc: reviewPrompt },
  { name: 'security', doc: securityPrompt },
];
