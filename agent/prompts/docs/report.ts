import { bold, code, doc, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const reportPrompt: Doc = doc(
  { description: 'Summarise this session as done, changed, verified and open' },
  p(
    `Review this session yourself. Don't use subagents. Don't modify files. Don't run new checks. Report what happened. Use ${code('git status')} for the file list.`,
  ),
  p('Output, in this order:'),
  ul([
    bold('Goal'),
    bold('Done'),
    `${bold('Files changed')} (from the session and ${code('git status')})`,
    `${bold('Verified')}: only checks actually run, with their results`,
    bold('Not verified'),
    bold('Open issues'),
    bold('Next step'),
  ]),
  p('Start with a one-line outcome. End with the next step.'),
);
