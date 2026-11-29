// oxlint-disable max-dependencies -- the registry imports every skill by design
import type { Doc } from '@devastion/pi-lib';

import { codeInvestigate } from '../skills/analysis/code-investigate/skill.ts';
import { decisionRecord } from '../skills/analysis/decision-record/skill.ts';
import { planCritique } from '../skills/analysis/plan-critique/skill.ts';
import { sourceRating } from '../skills/analysis/source-rating/skill.ts';
import { bugFix } from '../skills/code/bug-fix/skill.ts';
import { codeEdit } from '../skills/code/code-edit/skill.ts';
import { codeSimplify } from '../skills/code/code-simplify/skill.ts';
import { databaseMigration } from '../skills/code/database-migration/skill.ts';
import { dependencyUpgrade } from '../skills/code/dependency-upgrade/skill.ts';
import { performanceProfile } from '../skills/code/performance-profile/skill.ts';
import { textParsing } from '../skills/code/text-parsing/skill.ts';
import { conceptExplain } from '../skills/docs/concept-explain/skill.ts';
import { docsWrite } from '../skills/docs/docs-write/skill.ts';
import { meetingMinutes } from '../skills/docs/meeting-minutes/skill.ts';
import { pandoc } from '../skills/docs/pandoc/skill.ts';
import { amber } from '../skills/ops/amber/skill.ts';
import { incidentPostmortem } from '../skills/ops/incident-postmortem/skill.ts';
import { logAnalysis } from '../skills/ops/log-analysis/skill.ts';
import { makefile } from '../skills/ops/makefile/skill.ts';
import { piSetup } from '../skills/ops/pi-setup/skill.ts';
import { runbook } from '../skills/ops/runbook/skill.ts';
import { shellScript } from '../skills/ops/shell-script/skill.ts';
import { zshConfig } from '../skills/ops/zsh-config/skill.ts';
import { commitMessage } from '../skills/release/commit-message/skill.ts';
import { releaseNotes } from '../skills/release/release-notes/skill.ts';
import { apiReview } from '../skills/review/api-review/skill.ts';
import { changeReview } from '../skills/review/change-review/skill.ts';
import { namingReview } from '../skills/review/naming-review/skill.ts';
import { proseReview } from '../skills/review/prose-review/skill.ts';
import { sqlReview } from '../skills/review/sql-review/skill.ts';
import { securityChecklist } from '../skills/security/security-checklist/skill.ts';
import { securityReview } from '../skills/security/security-review/skill.ts';
import { agentConduct } from '../skills/session/agent-conduct/skill.ts';
import { sessionReport } from '../skills/session/session-report/skill.ts';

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
