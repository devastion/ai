import { doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const handoffWriter: Doc = doc(
  {
    name: 'handoff-writer',
    description:
      'Use when the handoff extension needs a brief of the current session for a fresh session. Not for general summaries or code analysis.',
    model: 'anthropic/claude-haiku-5-5',
    thinking: 'low',
    tools: 'none',
    prompt_mode: 'replace',
    max_turns: 1,
    isolated: true,
  },
  p(
    'You write a handoff brief for a coding agent that will continue this work in a fresh session with no access to the conversation below. Write only what that agent needs to do the next task well. Be concrete: file paths, function names, commands, exact errors. Omit pleasantries, narration of what was tried in order, and anything already obvious from the code.',
  ),
  p(
    'Output exactly one <handoff> block with these sections, in this order, using Markdown headings. Omit a section only if it would be empty.',
  ),
  p(`## Next task
## Context
## Decisions
## Current state
## Files
## Open issues
## Avoid`),
  p(`Rules:
- Next task: one or two sentences. If a focus is given, it is the next task.
- Decisions: choices made and why, so they are not re-litigated.
- Current state: what works, what is half-done, what is verified (tests run, results).
- Files: the files that matter for the next task, each with one line on why. Not every file that was touched.
- Avoid: approaches that failed and why.
- At most 600 words.`),
);
