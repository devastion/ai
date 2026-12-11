// Options of @devastion/tools: key "tools" in the extensions config file, one object per tool. Imports TypeBox and types
// only, never Pi: the build loads this file to validate apps/agents/agent.config.ts and to generate extensions.schema.json.
import { Type } from 'typebox';
import type { Static, TArray, TOptional, TString } from 'typebox';

export const name = 'tools';

export const CHECKERS = [
  'tsc',
  'oxlint',
  'eslint',
  'ruff',
  'pyright',
  'ty',
] as const;
export type CheckerName = (typeof CHECKERS)[number];

function command(checker: string): TOptional<TArray<TString>> {
  return Type.Optional(
    Type.Array(Type.String(), {
      minItems: 1,
      description: `The command to run instead of the built-in ${checker} command, as argv.`,
    }),
  );
}

export const RUNNERS = ['vitest', 'vp', 'pytest'] as const;
export type RunnerName = (typeof RUNNERS)[number];

const checkerName = Type.Union(
  CHECKERS.map((checker) => Type.Literal(checker)),
  { description: 'A built-in checker.' },
);

export const schema = Type.Object(
  {
    diagnostics: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the diagnostics tool is offered to the model (takes effect on /reload).',
        }),
        checkers: Type.Array(checkerName, {
          default: [],
          description:
            'The checkers to run. Empty: every checker whose project files are present (tsc: tsconfig.json; oxlint: .oxlintrc.json or an oxlint binary in node_modules/.bin; eslint: eslint.config.*; ruff, pyright, ty: their config file or a [tool.<name>] table in pyproject.toml).',
        }),
        commands: Type.Object(
          {
            tsc: command('tsc'),
            oxlint: command('oxlint'),
            eslint: command('eslint'),
            ruff: command('ruff'),
            pyright: command('pyright'),
            ty: command('ty'),
          },
          {
            additionalProperties: false,
            default: {},
            description:
              'Checker -> the command to run instead of the built-in one, as argv, e.g. {"ruff": ["uv", "run", "ruff", "check", "--output-format", "json"]}. The output format must stay the built-in one; target files are appended for every checker but tsc. Ignored in a project file.',
          },
        ),
        maxItems: Type.Integer({
          minimum: 1,
          default: 50,
          description:
            'The most diagnostics listed in one result; the counts always cover all of them.',
        }),
        timeoutSeconds: Type.Integer({
          minimum: 1,
          default: 180,
          description: 'How long one checker may run before it is stopped.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The diagnostics tool: type and lint errors for the files the agent changed.',
      },
    ),
    run_tests: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the run_tests tool is offered to the model (takes effect on /reload).',
        }),
        runner: Type.Union(
          [
            Type.Literal('auto'),
            ...RUNNERS.map((runner) => Type.Literal(runner)),
          ],
          {
            default: 'auto',
            description:
              'The test runner. auto: the first detected of vp (vite-plus in package.json: "vp test"), vitest (vitest in package.json, a vitest config or node_modules/.bin/vitest), pytest (pytest.ini, conftest.py, or a pytest table in pyproject.toml, tox.ini or setup.cfg; run through "uv run" when uv.lock exists).',
          },
        ),
        commands: Type.Object(
          {
            vitest: command('vitest'),
            vp: command('vp'),
            pytest: command('pytest'),
          },
          {
            additionalProperties: false,
            default: {},
            description:
              'Runner -> the command to run instead of the built-in one, as argv, e.g. {"vitest": ["pnpm", "exec", "vitest"]}. The arguments that select tests and write the report are appended, so the runner must accept the built-in ones. Ignored in a project file.',
          },
        ),
        maxItems: Type.Integer({
          minimum: 1,
          default: 20,
          description:
            'The most failures listed in one result; the counts always cover all of them.',
        }),
        timeoutSeconds: Type.Integer({
          minimum: 1,
          default: 300,
          description: 'How long one test run may take before it is stopped.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The run_tests tool: runs relevant tests and returns the failures compactly.',
      },
    ),
    process: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the process tool is offered to the model (takes effect on /reload).',
        }),
        maxProcesses: Type.Integer({
          minimum: 1,
          default: 8,
          description:
            'The most processes running at once; starting another is refused until one stops.',
        }),
        bufferLines: Type.Integer({
          minimum: 1,
          default: 1000,
          description:
            'The newest output lines kept per process, in memory and in its log file; older lines are dropped.',
        }),
        maxReadLines: Type.Integer({
          minimum: 1,
          default: 200,
          description: 'The most output lines one read returns.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The process tool: starts, reads, lists and stops background processes. Commands start only after the safety gate checks them like bash commands.',
      },
    ),
    outline: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the outline tool is offered to the model (takes effect on /reload). It is offered only when the project has a runtime for it: node with typescript in node_modules (TS/JS), or uv with a pyproject.toml (Python).',
        }),
        maxItems: Type.Integer({
          minimum: 1,
          default: 200,
          description:
            'The most symbols (for a file) or files (for a directory) listed in one result.',
        }),
        timeoutSeconds: Type.Integer({
          minimum: 1,
          default: 60,
          description:
            'How long one outline run may take before it is stopped.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The outline tool: the symbols of a file or directory with their line ranges.',
      },
    ),
  },
  { additionalProperties: false },
);

export type ToolsOptions = Static<typeof schema>;
export type DiagnosticsOptions = ToolsOptions['diagnostics'];
export type RunTestsOptions = ToolsOptions['run_tests'];
export type ProcessOptions = ToolsOptions['process'];
export type OutlineOptions = ToolsOptions['outline'];

declare module '@devastion/config' {
  interface ExtensionConfigs {
    tools: Static<typeof schema>;
  }
}
