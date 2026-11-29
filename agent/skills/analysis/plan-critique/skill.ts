// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const ROWS: ReadonlyArray<readonly [string, string]> = [
  ['challenge', 'current approach'],
  ['rethink', 'the problem'],
  ['assumptions', 'current task'],
  ['unknowns', 'current task'],
  ['evidence', 'current conclusions'],
];

export const planCritique: Doc = skillDoc({
  name: 'plan-critique',
  description:
    'Critiques your own plan, approach or conclusions and reports what does not hold. Use when the user asks to challenge or rethink an approach, list assumptions or unknowns, or back claims with evidence. To question the user instead, use grilling.',
  title: 'Plan critique',
  intro: [
    p(
      `Critique your own plan, approach or conclusions. Question your own work, not the user. The ${code('grilling')} skill questions the user.`,
    ),
  ],
  defaults: [
    ul([
      `Mode ${code('read-only')}: never modify files. Never commit or push.`,
      `The prompt can name one focus from Pointers. With no focus, use focus ${code('challenge')}.`,
    ]),
  ],
  workflow: [
    ol([
      '**Gather.** Read the files, docs and command output that bear on the target. Run read-only checks when you have a tool for them.',
      '**Test.** Apply the focus procedure to your own claims.',
      '**Classify.** Mark each claim verified, unverified or contradicted. Name the check that would settle each unverified claim.',
      '**Report.** Use the report shape below.',
    ]),
    section(
      'Focus procedures',
      ul([
        `**${code('challenge')}** (Devil's Advocate, Premortem, Occam's Razor): state the approach in two sentences. Argue against it with the strongest case. Assume it failed and rank the causes. Name each part the evidence does not require. If justified, propose a better approach and compare.`,
        `**${code('rethink')}** (First Principles Thinking): state the problem without reference to the current approach. List verified facts and constraints. Derive what any solution must satisfy. Compare the result with the current approach and name what was misunderstood.`,
        `**${code('assumptions')}**: list the assumptions the task made. Classify each and give the source for verified and contradicted ones. State the consequence if each is wrong. Put the ones that affect correctness first.`,
        `**${code('unknowns')}**: list what you do not know. For each, state why it matters and the cheapest way to find out. Put the ones that affect correctness, security or design decisions first.`,
        `**${code('evidence')}**: list each conclusion. Support it with a source, a doc or an executed check. Retract each unsupported claim.`,
      ]),
    ),
    section(
      'Report shape',
      ol([
        '**Bottom line**: one to three sentences. State whether the approach holds, and what changes if it does not.',
        `**Findings**: ordered by effect on correctness, each with a ${code('path:line')} or source and the consequence.`,
        '**Next checks**: the cheapest check that settles each open point.',
      ]),
      p('Omit an empty section.'),
    ),
  ],
  validation: [
    p(
      `Every finding carries a ${code('path:line')} or source. Drop or downgrade a finding that rests only on a guess.`,
    ),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, target]) => [code(focus), 'read-only', target, 'Focus procedures']),
    ),
  ],
});
