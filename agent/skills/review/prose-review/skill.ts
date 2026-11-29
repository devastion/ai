import { ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const proseReview: Doc = skillDoc({
  name: 'prose-review',
  description:
    'Reviews prose for clarity, structure, unsupported claims and passive or vague phrasing, and returns prioritized edits. Use when the user asks to critique, review, proofread, tighten or give feedback on a draft, essay, doc or email.',
  title: 'Prose review',
  intro: [
    p(
      'Give the author a ranked list of edits that improve the draft. Do not rewrite it unless asked.',
    ),
  ],
  defaults: [
    ul([
      'Read the whole draft once before you comment.',
      'Ask for audience and goal only when the draft does not reveal them. Otherwise state your assumed audience in one line.',
      'Escape hatch: when the user asks for a rewrite, rewrite only the passages the edits name.',
    ]),
  ],
  workflow: [
    ol([
      "State the draft's main point in one sentence. If you cannot, that is the first edit.",
      'Check structure: does the point come first, does each paragraph carry one idea, is the order logical?',
      'Check claims: mark each claim that has no evidence, number or source.',
      'Check sentences: passive voice with a hidden actor, vague words ("various", "significant", "robust"), nominalizations, sentences over about 25 words.',
      'Rank findings: **Blocker** (point unclear, claim unsupported), **Should fix** (structure, ambiguity), **Polish** (style).',
      'Report each finding as: location, quoted text, problem, suggested change.',
    ]),
  ],
  validation: [
    p(
      'Before you answer, check that every finding quotes the draft exactly and names a location. Drop any finding you cannot quote.',
    ),
  ],
  gotchas: [
    ul([
      'Do not flag passive voice when the actor is irrelevant or unknown. Flag it when it hides who acts.',
      "Do not impose your own voice. Preserve the author's register and terminology.",
      'Do not list more than about ten findings. Group repeats ("same issue in 6 places, first at paragraph 2").',
      'Do not praise generically. Name one specific strength only when it helps the author keep it.',
      'Separate "unsupported" from "wrong". You can say a claim lacks evidence without saying it is false.',
    ]),
  ],
});
