import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

const prefix =
  'git --no-lazy-fetch --no-optional-locks --no-pager -c core.fsmonitor=false -c log.showSignature=false';

function bounded(command: string): string {
  return `tmp=$(mktemp) || exit 1; trap 'rm -f "$tmp"' 0; (ulimit -c 0 || exit 1; ulimit -f 64 || exit 1; ${command} >"$tmp" 2>&1); rc=$?; size=$(wc -c <"$tmp") || exit 1; if [ "$size" -ge 32768 ]; then head -c 32768 "$tmp"; printf '\\n[git_inspect output truncated]\\n'; exit 1; fi; if [ "$rc" -ne 0 ]; then cat "$tmp"; exit "$rc"; fi; cat "$tmp"`;
}

const commands = {
  head: bounded(
    `{ branch=$(${prefix} symbolic-ref --quiet HEAD); rc=$?; if [ "$rc" -eq 1 ]; then branch='(detached)'; elif [ "$rc" -ne 0 ]; then exit "$rc"; else branch=\${branch#refs/heads/}; fi; oid=$(${prefix} rev-parse --verify --quiet HEAD); rc=$?; if [ "$rc" -eq 1 ] && [ "$branch" != '(detached)' ]; then oid='(initial)'; elif [ "$rc" -ne 0 ]; then exit "$rc"; fi; printf '# branch.oid %s\\n# branch.head %s\\n' "$oid" "$branch"; }`,
  ),
  'staged-stat': bounded(
    `${prefix} -c diff.relative=false diff --cached --stat --no-relative --ignore-submodules=none --no-renames --no-ext-diff --no-textconv -- ':(top)'`,
  ),
  history: bounded(
    `${prefix} log -30 --no-merges --no-show-signature --format='%h %s' --no-ext-diff --no-textconv`,
  ),
} as const;

// oxlint-disable-next-line eslint/new-cap -- TypeBox builder
const operationSchema = Type.Union([
  // oxlint-disable-next-line eslint/new-cap -- TypeBox builder
  Type.Literal('head'),
  // oxlint-disable-next-line eslint/new-cap -- TypeBox builder
  Type.Literal('staged-stat'),
  // oxlint-disable-next-line eslint/new-cap -- TypeBox builder
  Type.Literal('history'),
]);

export function registerInspect(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'git_inspect',
    label: 'Git inspect',
    description:
      'Read diagnostic Git information: head, staged-stat, or history. Results are not an atomic snapshot and must not be used for approval or execution. Head reports (initial) for unborn and (detached) for detached HEAD.',
    exposure: 'model-only',
    reachesTools: () => ['bash'],
    parameters: Type.Object(
      {
        operation: operationSchema,
      },
      { additionalProperties: false },
    ),
    // oxlint-disable-next-line eslint/max-params -- pi tool execution signature
    execute: async (_id, { operation }, signal, _update, ctx) => {
      try {
        const outcome = await ctx.executeTool(
          'bash',
          { command: commands[operation], timeout: 10 },
          signal === undefined ? {} : { signal },
        );
        if (outcome.isError || outcome.result.isError === true) {
          return { ...outcome.result, isError: true };
        }
        if (signal?.aborted === true) {
          return {
            content: [{ type: 'text', text: 'git_inspect aborted' }],
            details: {},
            isError: true,
          };
        }
        return outcome.result;
      } catch (error) {
        return {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          details: {},
          isError: true,
        };
      }
    },
  });
}
