import { code, ol, p, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const STATE = 'references/state-report.md';
const HANDOFF = 'references/continue-handoff-learn.md';

const ROWS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['status', 'read-only', 'current task', STATE],
  ['next', 'read-only', 'current task', STATE],
  ['verify', 'read-only', 'original requirements', STATE],
  ['check', 'read-only', 'current changes', STATE],
  ['continue', 'apply', 'current task', HANDOFF],
  ['handoff', 'read-only', 'current task', HANDOFF],
  ['learn', 'apply', 'current session', HANDOFF],
];

export const sessionReport: Doc = skillDoc({
  name: 'session-report',
  description:
    'Reports the state of the current work with evidence, bottom line first. Use when the user asks for status, next step, handoff, lessons for AGENTS.md, to continue or resume the task, to verify against requirements, or to run the checks.',
  title: 'Session state',
  intro: [
    p(
      'Report the state of the work with evidence. Give the answer first: start with the conclusion, group supporting points under one governing statement and order them by importance.',
    ),
  ],
  defaults: [
    ul([
      `Mode ${code('read-only')} for every focus except ${code('continue')} and ${code('learn')}. Focus ${code('continue')} modifies files in the scope. Focus ${code('learn')} edits ${code('AGENTS.md')} only after approval.`,
      'Never commit or push.',
      `The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use focus ${code('status')}.`,
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Take the task from the conversation, the plan and the uncommitted diff. The scope is the task and the code it directly affects (callers, new units).',
      `**Observe.** Run ${code('git status --short')} and ${code('git diff HEAD')}. Read each untracked file that relates to the task.`,
      '**Apply the focus.** Follow its section of the reference.',
      `**Answer.** Fill ${code('templates/report.md')}. Put the bottom line first.`,
    ]),
  ],
  validation: [
    p(
      'Call a requirement done only when a check that you ran in this session proves it. Before any claim of success, name the command, show its exit status and quote the line that proves the claim. A check from an earlier session or another agent counts only when you ran it again.',
    ),
  ],
  gotchas: [
    ul([
      `Support each claim with evidence: ${code('path:line')}, a command result or a concrete scenario.`,
      'Mark an inference as inferred and name the check that would confirm it.',
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, mode, target, ref]) => [code(focus), mode, target, code(ref)]),
    ),
    ul([`${code('templates/report.md')}: answer format.`]),
  ],
});
