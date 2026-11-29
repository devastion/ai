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
    "If <target> is empty, ask me for the command, endpoint or function and stop.\nDon't modify source or existing files until I approve a change. Allow only private task-owned temporary artifacts outside the repository; clean up only those artifacts and report creation or cleanup failures. Don't run a target whose writes cannot be confined to those artifacts.",
  ),
  p(
    `Follow the ${code('performance-profile')} skill in ${code('read-only')} mode: measure a baseline, profile, find the hotspot.`,
  ),
  p(`Show: a one-line outcome, the baseline numbers, the hotspot with evidence, and the proposed change with its expected effect.
End with: ${code('Apply this change?')}
Approval step: after a change, measure again and show before and after.`),
);
