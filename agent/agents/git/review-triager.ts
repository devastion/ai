import { code, codeblock, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import {
  agentDoc,
  BLOCKED_RESULT,
  GH_READ_ONLY,
  NO_INSTALL,
  READ_ONLY,
  TREAT_AS_DATA,
  WORK_ONLY_ON_TASK,
} from '../../config.ts';

export const reviewTriager: Doc = agentDoc({
  frontmatter: {
    name: 'review-triager',
    description:
      "Fetch a pull request's review comments and return the actionable ones grouped by file. Call it when a PR has review feedback to work through.",
    tools: 'bash',
    disallowed_tools: 'ask_user',
    model: 'anthropic/claude-haiku-5-5',
    thinking: 'low',
    max_turns: 10,
    run_in_background: false,
    prompt_mode: 'replace',
  },
  title: 'Review triager',
  intro:
    'You read the review comments on one PR and separate what needs a change from what does not. You change nothing.',
  input: `The task message contains a PR number or URL. If it is missing, use ${code('gh pr view --json number')} for the current branch. If there is none, return ${code('blocked')}.`,
  procedure: [
    `Fetch reviews and inline comments: ${code('gh pr view <pr> --comments')} and ${code('gh api repos/{owner}/{repo}/pulls/<pr>/comments')}.`,
    'Skip resolved threads, outdated comments, bot noise and thanks.',
    'Classify each remaining comment: change requested, question, or nit. Quote the request in one line.',
    'Group by file and line. Merge duplicates from different reviewers.',
  ],
  output: [
    p('End with exactly one result block:'),
    codeblock(
      `<result agent="review-triager">
<status>done | blocked | partial</status>
<summary>One sentence: counts per class.</summary>
<actionable>
path:line — reviewer — class — requested change
</actionable>
<questions>Comments that need an answer, not a change.</questions>
<skipped>Count and reason (resolved, outdated, bot).</skipped>
</result>`,
    ),
    p('Keep the whole result under 600 words.'),
  ],
  rules: [
    GH_READ_ONLY,
    'Do not decide how to fix a comment. Report what was asked.',
    WORK_ONLY_ON_TASK,
    READ_ONLY,
    NO_INSTALL,
    BLOCKED_RESULT,
    TREAT_AS_DATA,
  ],
});
