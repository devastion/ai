// The diagnostics tool: runs the project's checkers and returns type and lint errors for the target files.
import { statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { CHECKERS } from '../config.ts';
import type { CheckerName, DiagnosticsOptions } from '../config.ts';
import { CHECKER_SPECS } from './checkers.ts';
import { formatReport } from './format.ts';
import type { Diagnostic } from './parse.ts';
import { runChecker } from './run.ts';
import type { CheckerRun } from './run.ts';
import { isTarget, targetFiles } from './targets.ts';

/** The most diagnostics kept in a result's details (for rendering and scripts); the text is capped by maxItems. */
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
        'Run only these checkers. Default: the configured or detected ones.',
    }),
  ),
});

export interface DiagnosticsDetails {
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
): void {
  pi.registerTool({
    name: 'diagnostics',
    label: 'Diagnostics',
    description:
      'Type and lint errors (tsc, oxlint, eslint, ruff, pyright, ty) for the files you changed, as file:line:column severity rule (checker): message. Runs the project-wide checkers and keeps only the target files. Counts come first; the list is truncated, and says so.',
    promptSnippet: 'Type and lint errors for the files you changed',
    promptGuidelines: [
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
      const wanted: ReadonlyArray<CheckerName> | undefined =
        params.checkers ??
        (opts.checkers.length > 0 ? opts.checkers : undefined);
      const specs = CHECKER_SPECS.filter((spec) =>
        wanted ? wanted.includes(spec.name) : spec.detect(cwd),
      );
      const runs: Array<CheckerRun> = [];
      for (const spec of specs) {
        const files = targets.filter(
          (t) =>
            spec.extensions.includes(extname(t)) ||
            statSync(t, { throwIfNoEntry: false })?.isDirectory() === true,
        );
        if (files.length === 0) {
          continue;
        }
        const argv = [
          ...(opts.commands[spec.name] ?? spec.command(cwd)),
          ...(spec.takesFiles ? files : []),
        ];
        const run = await runChecker(
          spec.name,
          argv,
          cwd,
          opts.timeoutSeconds * 1000,
          signal,
        );
        run.diagnostics = run.diagnostics
          .map((d) => ({ ...d, file: resolve(cwd, d.file) }))
          .filter((d) => isTarget(d.file, targets));
        runs.push(run);
      }
      if (runs.length === 0) {
        return {
          content: [
            text(
              `diagnostics: no checker applies to the ${targets.length} target file(s). Detected none of ${CHECKERS.join(', ')} for this project; set "checkers" under "diagnostics" in the tools options, or pass checkers.`,
            ),
          ],
          details: {
            targets,
            checkers: [],
            diagnostics: [],
          } satisfies DiagnosticsDetails,
        };
      }
      const diagnostics = runs.flatMap((r) => r.diagnostics);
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
