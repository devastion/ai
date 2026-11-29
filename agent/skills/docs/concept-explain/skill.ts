// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { item, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const conceptExplain: Doc = skillDoc({
  name: 'concept-explain',
  description:
    'Writes onboarding explanations of a system, codebase, concept or tool for a reader new to it, with glossary, worked example and simple-to-complex path. Use when the user asks to explain for a newcomer, onboard someone, ELI5, write a primer, or explain from scratch.',
  title: 'Concept explain',
  intro: [
    p(
      'Produce an explanation a reader with no prior context can follow without looking anything up.',
    ),
  ],
  defaults: [
    ul([
      'Assume the reader knows general programming or the field basics, but nothing about this subject. If the audience is stated, follow it. Otherwise state the assumed audience in one line.',
      'Ground facts in the actual material (code, docs) when it is available. Read it before explaining.',
    ]),
  ],
  workflow: [
    ol([
      "Name the reader's goal: what they should be able to do or understand afterward.",
      'List every term and acronym the explanation needs. Order them so each is defined using only earlier terms.',
      item(
        'Write in this order:',
        ul([
          '**Big picture**: two or three sentences, what it is and why it exists.',
          '**Glossary**: only terms the reader will meet, one line each.',
          '**Worked example**: one concrete, small, end-to-end case with real inputs and outputs, walked step by step.',
          '**Layers**: add one concept at a time, simple to complex. Each layer builds on the example.',
          '**Where to go next**: two or three pointers to deeper material.',
        ]),
      ),
      'Cut anything the goal does not need.',
    ]),
  ],
  validation: [
    p(
      'Scan the text top to bottom: every term must be defined at or before first use. Re-run the worked example against the real system or source; its inputs and outputs must be correct.',
    ),
  ],
  gotchas: [
    ul([
      'Curse of knowledge: words that feel obvious (internal names, acronyms, "just", "simply") are the failure points. Define or delete them.',
      'One term per concept. Do not alternate synonyms.',
      "Do not start with history or architecture of everything. Start with the example's problem.",
      'Do not use several examples; one example extended across layers teaches better.',
      'Analogies: use at most one, and state where it breaks.',
      'Do not present simplifications as full truth. Mark them ("roughly", "in the common case") and say what the later layer corrects.',
    ]),
  ],
});
