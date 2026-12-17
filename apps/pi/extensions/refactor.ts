import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { extname, relative } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { createPatch } from 'diff';
import { Type } from 'typebox';

import { isPathWithin, privatePath, resolveToolPath } from '../lib/path.ts';
import { confirmOverlay } from '../lib/ui/confirm-dialog.ts';

type Plan = {
  path: string;
  before: string;
  after: string;
  hash: string;
  count: number;
};
const plans = new Map<string, Plan>();
const input = Type.Object(
  {
    path: Type.String({ minLength: 1, maxLength: 4096 }),
    from: Type.String({ minLength: 1, maxLength: 200 }),
    to: Type.String({ minLength: 1, maxLength: 200 }),
  },
  { additionalProperties: false },
);
function digest(text: string) {
  return createHash('sha256').update(text).digest('hex');
}
export default function refactor(pi: ExtensionAPI) {
  pi.registerTool({
    name: 'refactor_plan',
    label: 'Preview symbol rename',
    description:
      'Plan and preview a literal identifier rename in one local TS/JS file. This is not a semantic project-wide refactor. Use LSP references separately.',
    parameters: input,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    async execute(_id, { path, from, to }, _signal, _update, ctx) {
      if (!ctx.isProjectTrusted()) {
        throw new Error('Requires a trusted workspace.');
      }
      if (
        !/^[A-Za-z_$][\w$]*$/u.test(from) ||
        !/^[A-Za-z_$][\w$]*$/u.test(to)
      ) {
        throw new Error('Names must be identifiers.');
      }
      const root = await realpath(ctx.cwd);
      const target = await realpath(resolveToolPath(path, ctx.cwd));
      if (
        !isPathWithin(root, target) ||
        privatePath(target) ||
        !['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts'].includes(
          extname(target),
        )
      ) {
        throw new Error('Expected a public TS/JS file in the workspace.');
      }
      const before = await readFile(target, 'utf8');
      const escaped = from.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
      const matches = [
        ...before.matchAll(new RegExp(`\\b${escaped}\\b`, 'gu')),
      ];
      if (!matches.length) {
        throw new Error('No matching identifiers.');
      }
      const after = before.replaceAll(new RegExp(`\\b${escaped}\\b`, 'gu'), to);
      const id = crypto.randomUUID().slice(0, 8);
      plans.set(id, {
        path: target,
        before,
        after,
        hash: digest(before),
        count: matches.length,
      });
      return {
        content: [
          {
            type: 'text',
            text: `Plan ${id} · ${matches.length} literal matches in ${relative(root, target)}\n--- preview ---\n${createPatch(relative(root, target), before, after, undefined, undefined, { context: 2 })}\nNot semantic. Use /refactor-apply ${id} to apply after review.`,
          },
        ],
        details: { planId: id, matchCount: matches.length },
      };
    },
  });
  pi.registerTool({
    name: 'refactor_apply',
    label: 'Apply reviewed rename',
    description: 'Apply a non-stale literal rename plan after confirmation.',
    parameters: Type.Object(
      { planId: Type.String({ minLength: 1, maxLength: 80 }) },
      { additionalProperties: false },
    ),
    async execute(_tool, { planId }, _signal, _update, ctx) {
      if (!ctx.isProjectTrusted()) {
        throw new Error('Requires a trusted workspace.');
      }
      const plan = plans.get(planId.trim());
      if (!plan) {
        throw new Error('Plan missing or already applied.');
      }
      if (
        (await realpath(plan.path)) !== plan.path ||
        privatePath(plan.path) ||
        !isPathWithin(await realpath(ctx.cwd), plan.path) ||
        digest(await readFile(plan.path, 'utf8')) !== plan.hash
      ) {
        plans.delete(planId.trim());
        throw new Error('Plan is stale; generate a new preview.');
      }
      if (!ctx.hasUI) {
        throw new Error('Confirmation UI unavailable.');
      }
      const confirmed = await confirmOverlay(
        ctx,
        'Apply this rename?',
        `${plan.count} literal matches in ${relative(ctx.cwd, plan.path)}. This replaces the file content.`,
        {
          patch: createPatch(
            relative(ctx.cwd, plan.path),
            plan.before,
            plan.after,
            undefined,
            undefined,
            { context: 2 },
          ),
        },
      );
      if (!confirmed) {
        return {
          content: [{ type: 'text', text: 'Cancelled.' }],
          details: undefined,
        };
      }
      const result = await ctx.executeTool('write', {
        path: plan.path,
        content: plan.after,
      });
      if (result.isError) {
        throw new Error('Write was blocked or failed.');
      }
      plans.delete(planId.trim());
      return {
        content: [{ type: 'text', text: 'Rename applied.' }],
        details: undefined,
      };
    },
  });
}
