import { code, item, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const commitMessage: Doc = skillDoc({
  name: 'commit-message',
  description:
    "Writes commit messages in the repo's style and creates focused commits, splitting files by hunk when needed. Use when the user asks to commit, write a commit message, split changes into commits, or stage and commit work.",
  frontmatter: { 'disable-model-invocation': true },
  title: 'Commit message',
  intro: [
    p(
      `Write focused commit messages that explain why. ${code('/commit')} currently drafts a plan from existing staged changes but cannot execute commits. ${code('--mono')} selects one commit and ${code('--atomic')} selects an atomic sequence. Use ${code('--conventional')} or ${code('--imperative')} to choose a style. The manual workflow below is separate and may stage working-tree changes when the user asks for that work.`,
    ),
  ],
  defaults: [
    ul([
      `Inspect with ${code('git status --short')} and ${code('git diff --stat')}, then ${code('git diff')} on the files you commit.`,
      `Stage explicit paths with ${code('git add <path>')}. Use ${code('git add -p')} when one file holds two concerns.`,
    ]),
  ],
  workflow: [
    ol([
      'Group changes by purpose. One purpose is one commit. Unrelated changes (feature, fix, formatting, dependency bump) are separate commits.',
      `Use the requested style, or detect it from history: conventional when more than half of the last 30 non-merge subjects have a lowercase conventional-shaped prefix (including types outside the allowed list), otherwise imperative, including when history is unavailable. ${code('check-message.py')} applies the same rule; new messages must use the allowed types below.`,
      'Stage the paths of one group.',
      item(
        'Write the message:',
        ul([
          `Subject, conventional style: ${code('type(scope): imperative summary')}. Imperative style: ${code('Add X')}, capitalised, no type prefix.`,
          'Aim for 50 characters, never more than 72, no trailing period.',
          'Blank line, then a body wrapped at 72 characters.',
          'Body: why the change is needed and any trade-off. The diff already shows what.',
          `Breaking change in conventional style: ${code('!')} after the type or scope, plus a ${code('BREAKING CHANGE:')} footer.`,
        ]),
      ),
      `If ${code('CHANGELOG.md')} exists, add the entry under its unreleased section in the same commit.`,
      'Commit, then repeat from step 3 for the next group.',
    ]),
  ],
  validation: [
    ul([
      `${code('git diff --cached --stat')} lists only the intended paths before each commit.`,
      `${code('git status --short')} is empty, or shows only changes you left out on purpose, after the last commit.`,
      `${code('python3 scripts/check-message.py HEAD')} prints ${code('PASS')} after each commit (resolve ${code('scripts/')} against this skill's directory). It detects the style, then checks the subject form, length and period, the blank line, body wrap and the ${code('!')} and ${code('BREAKING CHANGE:')} pair. Check a draft before you commit with ${code('python3 scripts/check-message.py <file>')} or ${code('-')} for stdin. Force a style with ${code('--style conventional')} or ${code('--style imperative')}.`,
    ]),
  ],
  gotchas: [
    ul([
      `Never run ${code('git add -A')}, ${code('git add .')} or ${code('git commit -a')}. They pick up secrets, build output and unrelated edits.`,
      'Never amend, rebase, reset or force-push unless the user asks. A hook failure means the commit did not happen: fix the cause and create a new commit.',
      `Never skip hooks with ${code('--no-verify')}.`,
      `Conventional types are ${code('feat')}, ${code('fix')}, ${code('docs')}, ${code('style')}, ${code('refactor')}, ${code('perf')}, ${code('test')}, ${code('build')}, ${code('ci')}, ${code('chore')}, ${code('revert')}. Do not invent others.`,
      'A body that restates the diff ("changed X to Y") fails the rule. State the reason.',
      `Pass a multi-line message with several ${code('-m')} flags or a file, not a shell string with embedded newlines.`,
      'Do not commit files that hold secrets. Warn the user instead.',
    ]),
  ],
});
