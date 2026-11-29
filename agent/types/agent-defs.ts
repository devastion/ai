// oxlint-disable max-dependencies -- the registry imports every agent
import type { Doc } from '@devastion/pi-lib';

import { architect } from '../agents/analysis/architect.ts';
import { handoffWriter } from '../agents/analysis/handoff-writer.ts';
import { planCritic } from '../agents/analysis/plan-critic.ts';
import { planner } from '../agents/analysis/planner.ts';
import { researcher } from '../agents/analysis/researcher.ts';
import { scout } from '../agents/analysis/scout.ts';
import { debuggerAgent } from '../agents/code/debugger.ts';
import { generalPurpose } from '../agents/code/general-purpose.ts';
import { implementer } from '../agents/code/implementer.ts';
import { simplifier } from '../agents/code/simplifier.ts';
import { testWriter } from '../agents/code/test-writer.ts';
import { verifier } from '../agents/code/verifier.ts';
import { docsWriter } from '../agents/docs/docs-writer.ts';
import { committer } from '../agents/git/committer.ts';
import { logSummarizer } from '../agents/ops/log-summarizer.ts';
import { reviewer } from '../agents/review/reviewer.ts';
import { securityReviewer } from '../agents/security/security-reviewer.ts';

export type AgentEntry = Readonly<{ file: string; doc: Doc }>;

/** Subagents whose `.md` is generated. Keep `file` relative to `agent/agents`, without extension. */
export const agentDefs: readonly AgentEntry[] = [
  { file: 'analysis/architect', doc: architect },
  { file: 'analysis/handoff-writer', doc: handoffWriter },
  { file: 'analysis/plan-critic', doc: planCritic },
  { file: 'analysis/planner', doc: planner },
  { file: 'analysis/researcher', doc: researcher },
  { file: 'analysis/scout', doc: scout },
  { file: 'code/debugger', doc: debuggerAgent },
  { file: 'code/general-purpose', doc: generalPurpose },
  { file: 'code/implementer', doc: implementer },
  { file: 'code/simplifier', doc: simplifier },
  { file: 'code/test-writer', doc: testWriter },
  { file: 'code/verifier', doc: verifier },
  { file: 'docs/docs-writer', doc: docsWriter },
  { file: 'git/committer', doc: committer },
  { file: 'ops/log-summarizer', doc: logSummarizer },
  { file: 'review/reviewer', doc: reviewer },
  { file: 'security/security-reviewer', doc: securityReviewer },
];
