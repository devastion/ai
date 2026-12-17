import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { documentArgs, readDocument } from '../../../apps/pi/lib/document.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import { qaCommand, resetOnBranch } from '../lib/command.ts';
import { compare, junit, summarize } from '../lib/junit.ts';

const usage =
  'Usage: /test-report <junit.xml> | failures [junit.xml] | compare <baseline.xml> <current.xml>';

export default function testReport(pi: ExtensionAPI) {
  let last: string | undefined;
  resetOnBranch(pi, () => {
    last = undefined;
  });
  qaCommand(
    pi,
    'test-report',
    'Inspect local JUnit XML results, grouped failures or changes since a baseline',
    (args, ctx) => {
      const [action, first, second, extra] = documentArgs(args);
      function load(path: string) {
        return junit(readDocument(ctx.cwd, path), sessionMask(pi.events).mask);
      }
      if (!action || extra !== undefined) {
        return usage;
      }
      if (action === 'compare') {
        if (!first || !second) {
          return usage;
        }
        const report = compare(load(first), load(second));
        last = second;
        return report;
      }
      const path = action === 'failures' ? (first ?? last) : action;
      if (
        !path ||
        second !== undefined ||
        (action !== 'failures' && first !== undefined)
      ) {
        return usage;
      }
      const report = summarize(load(path), action === 'failures');
      last = path;
      return report;
    },
  );
}
