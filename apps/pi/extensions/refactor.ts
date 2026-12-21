import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { renamePlans } from '../lib/rename.ts';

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
      const applied = await plans.apply(ctx, planId.trim(), signal);
      return {
        content: [
          { type: 'text', text: applied ? 'Rename applied.' : 'Cancelled.' },
        ],
        details: undefined,
      };
    },
  });
}
