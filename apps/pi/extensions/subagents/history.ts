import { readLocalHistory } from '@devastion/shared/git-workspace';
import { truncateHead } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { cleanText } from '../../lib/text.ts';

export default function history(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'git_history',
    label: 'Local file history',
    description:
      'Read up to 20 local HEAD commits and patches for one literal repository-relative file, limited to 40 KiB or 1,000 lines. No network or checkout.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: Type.Object(
      {
        path: Type.String({ minLength: 1, maxLength: 4096 }),
      },
      { additionalProperties: false },
    ),
    async execute(_id, { path }, signal, _update, ctx) {
      if (!ctx.isProjectTrusted()) {
        throw new Error('Local history requires a trusted project.');
      }
      const result = await readLocalHistory(
        ctx.cwd,
        path,
        AbortSignal.any([
          AbortSignal.timeout(10_000),
          ...(signal ? [signal] : []),
        ]),
      ).catch(() => {
        throw new Error('Could not read local file history.');
      });
      const text = cleanText(result.stdout.toString('utf8'));
      const preview = truncateHead(text, {
        maxBytes: 40 * 1024,
        maxLines: 1000,
      });
      const notice =
        result.truncated || preview.truncated ? '\n[History truncated]' : '';
      return {
        content: [
          {
            type: 'text',
            text: preview.content + notice || 'No matching local commits.',
          },
        ],
        details: undefined,
      };
    },
  });
}
