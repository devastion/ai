import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const runbook: Doc = skillDoc({
  name: 'runbook',
  description:
    'Writes operations runbooks with prerequisites, copy-pasteable single-action steps, verification after each step, rollback and escalation. Use when the user asks for a runbook, playbook, SOP, ops procedure, on-call guide or deployment or recovery steps.',
  title: 'Runbook',
  intro: [
    p('Write a procedure that an on-call engineer can follow at 3 a.m. without interpretation.'),
  ],
  defaults: [
    ul([
      'Use Markdown with these sections in order: Purpose, Prerequisites, Steps, Rollback, Escalation.',
      `Take commands, hostnames and paths from the source material. Escape hatch: if one is unknown, write ${code('<PLACEHOLDER>')} and list it under open questions. Never invent it.`,
    ]),
  ],
  workflow: [
    ol([
      'Name the trigger and the expected end state in Purpose.',
      'Prerequisites: access, tools with versions, permissions, and the checks that confirm each.',
      `Steps: one action per step. Each step has the command in its own fenced block, then ${code('Expected:')} with the exact output or state, then what to do if it differs.`,
      'Mark irreversible steps with a warning before the command, and put a backup or snapshot step ahead of them.',
      'Rollback: ordered steps that undo the change, each with a verification, plus the point after which rollback is no longer possible.',
      'Escalation: who, how to reach them, after what condition or time, and what information to bring.',
    ]),
  ],
  validation: [
    p(
      `Before you finish, check that:\n- every step has a command block and an ${code('Expected:')} line;\n- no step contains two actions;\n- every variable is defined in Prerequisites or marked as a placeholder;\n- the Rollback section covers every irreversible step.`,
    ),
  ],
  gotchas: [
    ul([
      'Do not write "ensure that it works" or "check the logs". State the command and the expected output.',
      `Do not combine commands with ${code('&&')} to fit two actions into one step.`,
      'Do not use shell state from an earlier step unless the step says to export it.',
      'Commands must not need editing except for marked placeholders.',
      'Do not omit the case where a verification fails. Say to stop or roll back.',
    ]),
  ],
});
