import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { CHECKERS } from '../config.ts';
import type { DiagnosticsOptions } from '../config.ts';
import type { LspCheck } from '../lsp/check.ts';
import { runCheckers } from './check.ts';
import { formatReport } from './format.ts';
import { mergeDuplicates } from './merge.ts';
import type { Diagnostic } from './parse.ts';
import type { CheckerRun } from './run.ts';
import { targetFiles } from './targets.ts';

const MAX_DETAILS = 500;

const parameters = Type.Object({
  paths: Type.Optional(
    Type.Array(Type.String(), {
      description:
        'Files or directories to check. Default: the files changed by write/edit in this session plus the files git reports as changed.',
    }),
  ),
  checkers: Type.Optional(
    Type.Array(Type.Union(CHECKERS.map((c) => Type.Literal(c))), {
      description:
        'Run only these checkers, and no language server. Default: the configured or detected ones, plus the language servers when they are enabled.',
    }),
  ),
});

interface DiagnosticsDetails {
  targets: Array<string>;
  checkers: Array<Omit<CheckerRun, 'diagnostics'>>;
  diagnostics: Array<Diagnostic>;
}

interface TextContent {
  type: 'text';
  text: string;
}

function text(value: string): TextContent {
  return { type: 'text', text: value };
}

export function registerDiagnostics(
  pi: ExtensionAPI,
  options: () => DiagnosticsOptions,
  touched: ReadonlySet<string>,
  settleChecked: boolean,
  lsp: LspCheck | undefined,
): void {
  pi.registerTool({
    name: 'diagnostics',
    label: 'Diagnostics',
    description:
      'Type and lint errors (tsc, oxlint, eslint, ruff, pyright, ty, shellcheck, and language servers as lsp:<language>) for the files you changed, as file:line:column severity rule (checker): message. Runs the project-wide checkers and keeps only the target files. Counts come first; the list is truncated, and says so. A checker reported as incomplete did not validate every file: that is not a clean result.',
    promptSnippet: 'Type and lint errors for the files you changed',
    promptGuidelines: settleChecked
      ? []
      : [
          'After changing code, run diagnostics before saying the work is done, and fix every error it reports in the files you changed.',
        ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const opts = options();
      const cwd = ctx.cwd;
      const targets = await targetFiles(cwd, params.paths, touched);
      if (targets.length === 0) {
        return {
          content: [
            text(
              'diagnostics: no target files (no file was changed by write/edit in this session and git reports no changes). Pass paths to check specific files.',
            ),
          ],
          details: {
            targets,
            checkers: [],
            diagnostics: [],
          } satisfies DiagnosticsDetails,
        };
      }
      const runs = [
        ...(await runCheckers({
          cwd,
          targets,
          options: opts,
          wanted: params.checkers,
          skip: new Set(),
          trusted: ctx.isProjectTrusted(),
          signal,
        })),
        ...(lsp !== undefined && params.checkers === undefined
          ? await lsp(targets, new Set(), signal)
          : []),
      ];
      if (runs.length === 0) {
        return {
          content: [
            text(
              `diagnostics: no checker applies to the ${targets.length} target file(s). Detected none of ${CHECKERS.join(', ')} for this project and no language server handles them; set "checkers" under "diagnostics" in the tools options, or pass checkers.`,
            ),
          ],
          details: {
            targets,
            checkers: [],
            diagnostics: [],
          } satisfies DiagnosticsDetails,
        };
      }
      const diagnostics = mergeDuplicates(runs.flatMap((r) => r.diagnostics));
      const details: DiagnosticsDetails = {
        targets,
        checkers: runs.map(({ diagnostics: _omit, ...rest }) => rest),
        diagnostics: diagnostics.slice(0, MAX_DETAILS),
      };
      return {
        content: [
          text(
            formatReport({
              cwd,
              targets,
              runs,
              diagnostics,
              maxItems: opts.maxItems,
            }),
          ),
        ],
        details,
      };
    },
  });
}
