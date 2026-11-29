import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const meetingMinutes: Doc = skillDoc({
  name: 'meeting-minutes',
  description:
    'Turns meeting notes or a transcript into decisions, action items with owner and due date, and open questions. Use when the user asks to summarize a meeting, extract action items, write minutes, or list follow-ups and who owns what.',
  title: 'Meeting minutes',
  intro: [
    p(
      'Convert raw notes or a transcript into three separate lists: decisions, action items, open questions. Record only what the source says.',
    ),
  ],
  defaults: [
    ul([
      'Output Markdown with the sections below. Do not add a narrative summary unless asked.',
      'Date references like "Friday" or "next week" stay as written unless the source gives the meeting date. Escape hatch: if the meeting date is supplied, add the resolved date next to the original wording.',
    ]),
  ],
  workflow: [
    ol([
      'Read the whole source. Note attendees, meeting date, and topic if present.',
      'Extract **Decisions**: things agreed or settled. One line each, with the reason if stated.',
      `Extract **Action items** as a table: ${code('Action | Owner | Due | Source')}. Start each action with a verb. ${code('Source')} is the quote or timestamp.`,
      'Extract **Open questions**: unresolved, deferred, or disputed points, with who was to answer if stated.',
      `Write ${code('unknown')} in any Owner or Due cell the source does not state.`,
    ]),
  ],
  validation: [
    p(
      `For every row, check that the owner and due date appear in the source. If not, the cell must say ${code('unknown')}. Check that no item appears in two lists.`,
    ),
  ],
  gotchas: [
    ul([
      `Do not infer an owner from role, seniority, or who spoke last. "We should…" has no owner: ${code('unknown')}.`,
      'Do not invent due dates, and do not turn "soon" or "ASAP" into a date.',
      'A proposal nobody accepted is an open question, not a decision.',
      'Discussion of a possibility is not an action item. Require a commitment ("I\'ll", "can you", "let\'s do").',
      'Two people with the same first name: keep the name as written and flag the ambiguity.',
      'Transcript errors in names or numbers: keep the source spelling and flag the doubt, do not silently correct.',
      "Merge duplicates, but keep each distinct owner's separate commitment.",
    ]),
  ],
});
