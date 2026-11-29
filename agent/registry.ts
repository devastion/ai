// oxlint-disable max-dependencies -- the registry imports every skill, agent and prompt by design
import type { Doc } from '@devastion/pi-lib';

import { architect } from './agents/analysis/architect.ts';
import { handoffWriter } from './agents/analysis/handoff-writer.ts';
import { planCritic } from './agents/analysis/plan-critic.ts';
import { planner } from './agents/analysis/planner.ts';
import { researcher } from './agents/analysis/researcher.ts';
import { scout } from './agents/analysis/scout.ts';
import { debuggerAgent } from './agents/code/debugger.ts';
import { generalPurpose } from './agents/code/general-purpose.ts';
import { implementer } from './agents/code/implementer.ts';
import { simplifier } from './agents/code/simplifier.ts';
import { testWriter } from './agents/code/test-writer.ts';
import { verifier } from './agents/code/verifier.ts';
import { docsWriter } from './agents/docs/docs-writer.ts';
import { committer } from './agents/git/committer.ts';
import { logSummarizer } from './agents/ops/log-summarizer.ts';
import { reviewer } from './agents/review/reviewer.ts';
import { securityReviewer } from './agents/security/security-reviewer.ts';
import { critiquePrompt } from './prompts/analysis/critique.ts';
import { designPrompt } from './prompts/analysis/design.ts';
import { diagramPrompt } from './prompts/analysis/diagram.ts';
import { onboardPrompt } from './prompts/analysis/onboard.ts';
import { planPrompt } from './prompts/analysis/plan.ts';
import { researchPrompt } from './prompts/analysis/research.ts';
import { tracePrompt } from './prompts/analysis/trace.ts';
import { checkPrompt } from './prompts/code/check.ts';
import { debugPrompt } from './prompts/code/debug.ts';
import { explainPrompt } from './prompts/code/explain.ts';
import { finishPrompt } from './prompts/code/finish.ts';
import { fixPrompt } from './prompts/code/fix.ts';
import { healthPrompt } from './prompts/code/health.ts';
import { implementPrompt } from './prompts/code/implement.ts';
import { profilePrompt } from './prompts/code/profile.ts';
import { refactorPrompt } from './prompts/code/refactor.ts';
import { simplifyPrompt } from './prompts/code/simplify.ts';
import { tddPrompt } from './prompts/code/tdd.ts';
import { testPrompt } from './prompts/code/test.ts';
import { upgradePrompt } from './prompts/code/upgrade.ts';
import { docsPrompt } from './prompts/docs/docs.ts';
import { reportPrompt } from './prompts/docs/report.ts';
import { specPrompt } from './prompts/docs/spec.ts';
import { commitPrompt } from './prompts/git/commit.ts';
import { prPrompt } from './prompts/git/pr.ts';
import { readyPrompt } from './prompts/git/ready.ts';
import { releaseNotesPrompt } from './prompts/git/release-notes.ts';
import { resolveConflictsPrompt } from './prompts/git/resolve-conflicts.ts';
import { logsPrompt } from './prompts/ops/logs.ts';
import { postmortemPrompt } from './prompts/ops/postmortem.ts';
import { reviewPrompt } from './prompts/review/review.ts';
import { verifyPrompt } from './prompts/review/verify.ts';
import { securityPrompt } from './prompts/security/security.ts';
import { threatModelPrompt } from './prompts/security/threat-model.ts';
import { codeInvestigate } from './skills/analysis/code-investigate/skill.ts';
import { decisionRecord } from './skills/analysis/decision-record/skill.ts';
import { planCritique } from './skills/analysis/plan-critique/skill.ts';
import { sourceRating } from './skills/analysis/source-rating/skill.ts';
import { bugFix } from './skills/code/bug-fix/skill.ts';
import { codeEdit } from './skills/code/code-edit/skill.ts';
import { codeSimplify } from './skills/code/code-simplify/skill.ts';
import { databaseMigration } from './skills/code/database-migration/skill.ts';
import { dependencyUpgrade } from './skills/code/dependency-upgrade/skill.ts';
import { performanceProfile } from './skills/code/performance-profile/skill.ts';
import { textParsing } from './skills/code/text-parsing/skill.ts';
import { conceptExplain } from './skills/docs/concept-explain/skill.ts';
import { docsWrite } from './skills/docs/docs-write/skill.ts';
import { meetingMinutes } from './skills/docs/meeting-minutes/skill.ts';
import { pandoc } from './skills/docs/pandoc/skill.ts';
import { amber } from './skills/ops/amber/skill.ts';
import { incidentPostmortem } from './skills/ops/incident-postmortem/skill.ts';
import { logAnalysis } from './skills/ops/log-analysis/skill.ts';
import { makefile } from './skills/ops/makefile/skill.ts';
import { piSetup } from './skills/ops/pi-setup/skill.ts';
import { runbook } from './skills/ops/runbook/skill.ts';
import { shellScript } from './skills/ops/shell-script/skill.ts';
import { zshConfig } from './skills/ops/zsh-config/skill.ts';
import { commitMessage } from './skills/release/commit-message/skill.ts';
import { releaseNotes } from './skills/release/release-notes/skill.ts';
import { apiReview } from './skills/review/api-review/skill.ts';
import { changeReview } from './skills/review/change-review/skill.ts';
import { namingReview } from './skills/review/naming-review/skill.ts';
import { proseReview } from './skills/review/prose-review/skill.ts';
import { sqlReview } from './skills/review/sql-review/skill.ts';
import { securityChecklist } from './skills/security/security-checklist/skill.ts';
import { securityReview } from './skills/security/security-review/skill.ts';
import { agentConduct } from './skills/session/agent-conduct/skill.ts';
import { sessionReport } from './skills/session/session-report/skill.ts';

export type SkillEntry = Readonly<{ dir: string; doc: Doc }>;

/** Skills whose SKILL.md is generated. Keep `dir` relative to `agent/skills`. */
export const skills: readonly SkillEntry[] = [
  { dir: 'analysis/code-investigate', doc: codeInvestigate },
  { dir: 'analysis/decision-record', doc: decisionRecord },
  { dir: 'analysis/plan-critique', doc: planCritique },
  { dir: 'analysis/source-rating', doc: sourceRating },
  { dir: 'code/bug-fix', doc: bugFix },
  { dir: 'code/code-edit', doc: codeEdit },
  { dir: 'code/code-simplify', doc: codeSimplify },
  { dir: 'code/database-migration', doc: databaseMigration },
  { dir: 'code/dependency-upgrade', doc: dependencyUpgrade },
  { dir: 'code/performance-profile', doc: performanceProfile },
  { dir: 'code/text-parsing', doc: textParsing },
  { dir: 'docs/concept-explain', doc: conceptExplain },
  { dir: 'docs/docs-write', doc: docsWrite },
  { dir: 'docs/meeting-minutes', doc: meetingMinutes },
  { dir: 'docs/pandoc', doc: pandoc },
  { dir: 'ops/amber', doc: amber },
  { dir: 'ops/incident-postmortem', doc: incidentPostmortem },
  { dir: 'ops/log-analysis', doc: logAnalysis },
  { dir: 'ops/makefile', doc: makefile },
  { dir: 'ops/pi-setup', doc: piSetup },
  { dir: 'ops/runbook', doc: runbook },
  { dir: 'ops/shell-script', doc: shellScript },
  { dir: 'ops/zsh-config', doc: zshConfig },
  { dir: 'release/commit-message', doc: commitMessage },
  { dir: 'release/release-notes', doc: releaseNotes },
  { dir: 'review/api-review', doc: apiReview },
  { dir: 'review/change-review', doc: changeReview },
  { dir: 'review/naming-review', doc: namingReview },
  { dir: 'review/prose-review', doc: proseReview },
  { dir: 'review/sql-review', doc: sqlReview },
  { dir: 'security/security-checklist', doc: securityChecklist },
  { dir: 'security/security-review', doc: securityReview },
  { dir: 'session/agent-conduct', doc: agentConduct },
  { dir: 'session/session-report', doc: sessionReport },
];

export type AgentEntry = Readonly<{ file: string; doc: Doc }>;

/** Subagents whose `.md` is generated. Keep `file` relative to `agent/agents`, without extension. */
export const agents: readonly AgentEntry[] = [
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
  { name: 'diagram', doc: diagramPrompt },
  { name: 'onboard', doc: onboardPrompt },
  { name: 'trace', doc: tracePrompt },
  { name: 'fix', doc: fixPrompt },
  { name: 'finish', doc: finishPrompt },
  { name: 'check', doc: checkPrompt },
  { name: 'tdd', doc: tddPrompt },
  { name: 'refactor', doc: refactorPrompt },
  { name: 'health', doc: healthPrompt },
  { name: 'profile', doc: profilePrompt },
  { name: 'upgrade', doc: upgradePrompt },
  { name: 'spec', doc: specPrompt },
  { name: 'postmortem', doc: postmortemPrompt },
  { name: 'verify', doc: verifyPrompt },
  { name: 'threat-model', doc: threatModelPrompt },
  { name: 'ready', doc: readyPrompt },
  { name: 'release-notes', doc: releaseNotesPrompt },
  { name: 'resolve-conflicts', doc: resolveConflictsPrompt },
];
