// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ['locate', 'none', 'locate.md'],
  ['usage', 'none', 'locate.md'],
  ['commands', 'this project', 'locate.md'],
  ['config', 'this project', 'locate.md'],
  ['explore', 'this repository', 'understand.md'],
  ['explain', 'none', 'understand.md'],
  ['trace', 'none', 'understand.md'],
  ['why', 'none', 'understand.md'],
  ['dive-deeper', 'current task', 'understand.md'],
  ['invariants', 'none', 'understand.md'],
];

export const codeInvestigate: Doc = skillDoc({
  name: 'code-investigate',
  description:
    'Answers questions about a codebase with evidence from the code, read-only. Use when the user asks to find an implementation, find usages, explain code, trace a path, explore a repository, list project commands, explain configuration, or ask why code exists.',
  title: 'Code investigate',
  intro: [
    p(
      'Answer a question about the code with evidence from the code. Read-only: never modify files, commit or push.',
    ),
  ],
  defaults: [
    ul([
      'Without a named focus, follow the Workflow and read no reference.',
      'The prompt can name one focus. Read the matching reference before you start.',
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Read the target and the code it directly affects (callers, new units). Stay inside it unless the focus widens the scope.',
      '**Search.** Start with exact identifiers. Read only the parts of files that you need.',
      '**Follow.** Follow imports and references one level at a time until the question is answered.',
      '**Answer.** Use the shape below. Start with the conclusion (BLUF). When nothing is found, say so under Unknown.',
    ]),
    section(
      'Answer shape',
      ol([
        '**Bottom line**: one to three sentences that answer the question.',
        `**Evidence**: ${code('path:line')} with one short reason each. Put the most important item first.`,
        `**Relations**: ${code('A -> B')} chains with the linking symbol, when the focus asks for them.`,
        '**Unknown**: what you could not find or verify.',
      ]),
      p('Omit an empty section.'),
    ),
  ],
  validation: [
    p(
      `Before you answer, check that each claim rests on a file you read or a command you ran. In focus ${code('usage')}, ${code('dive-deeper')} and ${code('invariants')}, also name the callers and dependents that a change to the target would reach.`,
    ),
  ],
  gotchas: [
    ul([
      `Do not call code needless before you find why it exists (focus ${code('why')}).`,
      'Do not expose secret values in config answers. Name the variable or key only.',
      `Do not list a project command as working unless you ran it with a help flag or dry run. Otherwise list it as unverified with its source ${code('path:line')}.`,
      `Mark each inference as inferred. Label claims as fact or assumption in focus ${code('explore')}.`,
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, target, ref]) => [
        code(focus),
        'read-only',
        target,
        code(`references/${ref}`),
      ]),
    ),
  ],
});
