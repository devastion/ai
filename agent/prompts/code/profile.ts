import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const profilePrompt: Doc = doc(
  {
    description: 'Measure a performance problem before proposing changes',
    'argument-hint': '<target> [symptom]',
  },
  p(`<target>$1</target>
<symptom>\${@:2}</symptom>`),
  p(
    "If <target> is empty, ask me for the command, endpoint or function and stop.\nDon't modify files until I approve a change.",
  ),
  p(
    `Follow the ${code('performance-profile')} skill: measure a baseline, profile, find the hotspot.`,
  ),
  p(`Show: a one-line outcome, the baseline numbers, the hotspot with evidence, and the proposed change with its expected effect.
End with: ${code('Apply this change?')}
Approval step: after a change, measure again and show before and after.`),
);
