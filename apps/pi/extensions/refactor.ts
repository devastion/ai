import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { denial, yoloQuery } from '../lib/permissions.ts';
import type { YoloMode } from '../lib/permissions.ts';
import { renamePlans } from '../lib/rename.ts';
import { sessionMask } from '../lib/secrets.ts';
import { confirmOverlay } from '../lib/ui/confirm-dialog.ts';

export default function refactor(pi: ExtensionAPI) {
  const plans = renamePlans(pi.events);
  pi.on('session_tree', plans.clear);
  pi.on('session_shutdown', plans.clear);
  pi.registerTool({
    name: 'refactor_plan',
    label: 'Preview symbol rename',
    description:
      'Preview a literal identifier rename in one local TS/JS file, including comments and strings. Not a semantic rename. Use LSP references separately.',
    parameters: Type.Object(
      {
        path: Type.String({ minLength: 1, maxLength: 4096 }),
        from: Type.String({ minLength: 1, maxLength: 200 }),
        to: Type.String({ minLength: 1, maxLength: 200 }),
      },
      { additionalProperties: false },
    ),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    async execute(_id, { path, from, to }, _signal, _update, ctx) {
      const { id, count, preview } = await plans.preview(ctx, path, from, to);
      return {
        content: [
          {
            type: 'text',
            text: `Plan ${id} · ${count} literal matches\n--- preview ---\n${preview}\nCall refactor_apply with planId ${id} within five minutes to review the full patch.`,
          },
        ],
        details: { planId: id, matchCount: count },
      };
    },
  });
  pi.registerTool({
    name: 'refactor_apply',
    label: 'Apply reviewed rename',
    description:
      'Confirm and apply a single-use local refactor_plan. Generate a fresh preview after cancellation or failure.',
    parameters: Type.Object(
      { planId: Type.String({ minLength: 1, maxLength: 80 }) },
      { additionalProperties: false },
    ),
    async execute(_tool, { planId }, signal, _update, ctx) {
      if (!ctx.hasUI) {
        throw new Error('Confirmation UI unavailable.');
      }
      const applied = await plans.apply(
        ctx,
        planId.trim(),
        signal,
        (patch, count, path, stop) =>
          confirmOverlay(
            ctx,
            'Apply this rename?',
            `${count} literal matches in ${path}.`,
            { patch, signal: stop, timeout: 60_000 },
          ),
        async (path) => {
          if (
            pi.getAllTools().find((tool) => tool.name === 'edit')?.sourceInfo
              .source !== 'builtin'
          ) {
            throw new Error('Requires the built-in local edit tool.');
          }
          let mode: YoloMode = 'off';
          pi.events.emit(yoloQuery, (value: YoloMode) => {
            mode = value;
          });
          const reason = await denial(
            'edit',
            { path },
            ctx,
            undefined,
            sessionMask(pi.events).mask,
            undefined,
            mode,
          );
          if (reason) {
            throw new Error(reason);
          }
        },
      );
      return {
        content: [
          { type: 'text', text: applied ? 'Rename applied.' : 'Cancelled.' },
        ],
        details: undefined,
      };
    },
  });
}
