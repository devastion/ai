import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import {
  consumeStashedDraft,
  draftPreview,
  listStashedDrafts,
  stashDraft,
  swapStashedDraft,
} from '../lib/stash.ts';
import { inspectText } from '../lib/ui/inspect.ts';
import { toast } from '../lib/ui/toast.ts';

export default function stash(pi: ExtensionAPI) {
  pi.registerTool({
    name: 'prompt_stash',
    label: 'Stash a prompt draft',
    description:
      'Save, list or restore unsent prompt drafts. Saved drafts are stored locally in a private file.',
    parameters: Type.Object(
      {
        action: Type.Union([
          Type.Literal('save'),
          Type.Literal('list'),
          Type.Literal('restore'),
          Type.Literal('delete'),
        ]),
        text: Type.Optional(Type.String({ maxLength: 20_000 })),
        id: Type.Optional(Type.String({ maxLength: 80 })),
      },
      { additionalProperties: false },
    ),
    async execute(_id, { action, text, id }) {
      if (action === 'save') {
        const draft = await stashDraft(text ?? '');
        if (!draft) {
          throw new Error('Provide a nonblank draft.');
        }
        return {
          content: [{ type: 'text', text: `Stashed ${draft.id}.` }],
          details: undefined,
        };
      }
      if (action === 'list') {
        const items = await listStashedDrafts();
        return {
          content: [
            {
              type: 'text',
              text:
                items
                  .map(
                    (x) =>
                      `${x.id} · ${new Date(x.created).toLocaleString()} · ${x.text.slice(0, 100).replaceAll(/\s+/gu, ' ')}`,
                  )
                  .join('\n') || 'No stashed drafts.',
            },
          ],
          details: undefined,
        };
      }
      const draft = await consumeStashedDraft(id || undefined);
      if (!draft) {
        throw new Error('Draft not found.');
      }
      return {
        content: [
          {
            type: 'text',
            text: action === 'restore' ? draft.text : 'Draft deleted.',
          },
        ],
        details: undefined,
      };
    },
  });
  pi.registerCommand('stash', {
    description: 'List prompt drafts or restore the latest with /stash pop',
    async handler(args, ctx) {
      if (args.trim() === 'pop') {
        const draft = await consumeStashedDraft();
        if (!draft) {
          toast(ctx, 'No stashed drafts.', 'info');
          return;
        }
        ctx.ui.setEditorText(draft.text);
        return;
      }
      const items = await listStashedDrafts();
      if (!items.length) {
        toast(ctx, 'No stashed drafts.', 'info');
        return;
      }
      const report = items
        .map((draft) => `${draft.id} · ${draftPreview(draft, 100)}`)
        .join('\n');
      if (ctx.mode === 'tui') {
        await inspectText(ctx, `Stashed drafts · ${items.length}`, report);
      } else {
        toast(ctx, report, 'info');
      }
    },
  });
  pi.registerShortcut('alt+s', {
    description: 'Stash or swap the current prompt draft',
    async handler(ctx) {
      const current = ctx.ui.getEditorText();
      if (!current.trim()) {
        toast(ctx, 'Prompt draft is empty.', 'info');
        return;
      }
      const previous = await swapStashedDraft(current);
      if (previous) {
        ctx.ui.setEditorText(previous.text);
      }
      toast(ctx, previous ? 'Draft swapped.' : 'Draft stashed.', 'info');
    },
  });
}
