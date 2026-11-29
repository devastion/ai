import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const threatModelPrompt: Doc = doc(
  {
    description: 'Threat-model a system or feature at design time',
    'argument-hint': '<system>',
  },
  p('<system>$@</system>'),
  p(
    "If <system> is empty, ask me for the feature, service or design doc and stop.\nDon't modify files.",
  ),
  p(
    `Follow the ${code('security-review')} skill. From the code and docs, identify the assets, entry points, trust boundaries and data flows. Apply STRIDE per entry point.`,
  ),
  p(
    'Show: a one-line outcome, a Mermaid data-flow diagram, the threats ranked by likelihood times impact, the existing mitigations, and the recommended mitigations.',
  ),
);
