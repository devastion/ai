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
  'shellcheck',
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

export const LANGUAGES = [
  'go',
  'java',
  'lua',
  'python',
  'ruby',
  'rust',
  'svelte',
  'typescript',
] as const;
export type Language = (typeof LANGUAGES)[number];

export const PYTHON_SERVERS = ['pylsp', 'basedpyright', 'pyright'] as const;
export type PythonServer = (typeof PYTHON_SERVERS)[number];

function serverCommand(language: string): TOptional<TArray<TString>> {
  return Type.Optional(
    Type.Array(Type.String(), {
      minItems: 1,
      description: `The command that starts the ${language} language server on stdio, as argv.`,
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
            'The checkers to run. Empty: every checker whose project files are present (tsc: tsconfig.json; oxlint: .oxlintrc.json or an oxlint binary in node_modules/.bin; eslint: eslint.config.*; ruff, pyright, ty: their config file or a [tool.<name>] table in pyproject.toml; shellcheck: a .shellcheckrc or shellcheck on PATH). Ignored in a project file.',
        }),
        commands: Type.Object(
          {
            tsc: command('tsc'),
            oxlint: command('oxlint'),
            eslint: command('eslint'),
            ruff: command('ruff'),
            pyright: command('pyright'),
            ty: command('ty'),
            shellcheck: command('shellcheck'),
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
              'The test runner. auto: the first detected of vp (vite-plus in package.json: "vp test"), vitest (vitest in package.json, a vitest config or node_modules/.bin/vitest), pytest (pytest.ini, conftest.py, or a pytest table in pyproject.toml, tox.ini or setup.cfg; run through "uv run" when uv.lock exists). Ignored in a project file.',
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
        maxWaitSeconds: Type.Integer({
          minimum: 1,
          default: 300,
          description:
            'The longest a waitFor may wait; a longer timeoutSeconds is cut to this.',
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
            'Whether the outline tool is offered to the model (takes effect on /reload). It is offered only when the project has a runtime for it: node with typescript in node_modules (TS/JS), or uv with a pyproject.toml or uv.lock (Python).',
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
    references: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the references tool is offered to the model (takes effect on /reload). It uses the language servers, so it is offered only when lsp is enabled.',
        }),
        maxItems: Type.Integer({
          minimum: 1,
          default: 100,
          description:
            'The most references listed in one result; the counts always cover all of them.',
        }),
        timeoutSeconds: Type.Integer({
          minimum: 1,
          default: 120,
          description:
            'How long one lookup may take before it is stopped (a language server may load the whole project first).',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          "The references tool: a symbol's definition and references across the language server's workspace.",
      },
    ),
    settle_check: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether settle checks run: before the agent settles, the diagnostics checkers run on the files write/edit changed since the last prompt, and their errors go back to the model (takes effect on /reload). Uses the checkers, commands and timeout under "diagnostics", also when the diagnostics tool is disabled. Skipped in a project that is not trusted.',
        }),
        maxAttempts: Type.Integer({
          minimum: 1,
          default: 3,
          description:
            'The most settle checks per prompt; when the last one still finds errors, the agent settles and the user is told.',
        }),
        tests: Type.Boolean({
          default: false,
          description:
            'Whether a settle check also runs the tests related to those files with the run_tests runner and options (vitest and vp test; pytest has no related-test selection, so it is skipped). A project file can only turn it off.',
        }),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'Settle checks: the checkers run on the files a run changed, just before the agent settles.',
      },
    ),
    lsp: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether language servers are used: the lsp_* tools and /lsp are registered, and the diagnostics tool and settle checks add their diagnostics (takes effect on /reload). Servers start on first use, outside the safety gate; project-local binaries only in a trusted project.',
        }),
        idleTimeoutSeconds: Type.Integer({
          minimum: 0,
          default: 300,
          description:
            'How long a language server may stay unused before it is stopped; 0 keeps it running until the session ends.',
        }),
        waitMs: Type.Integer({
          minimum: 1,
          default: 1500,
          description:
            'How long to wait for a file’s diagnostics after opening it; a server that sends none in time makes the result incomplete, never clean.',
        }),
        pythonServer: Type.Union(
          [
            Type.Literal('auto'),
            ...PYTHON_SERVERS.map((server) => Type.Literal(server)),
          ],
          {
            default: 'auto',
            description:
              'The Python language server. auto: the first found of pylsp, basedpyright, pyright, each in a project .venv or node_modules/.bin first (trusted projects only), then on PATH.',
          },
        ),
        envAllowlist: Type.Array(Type.String({ minLength: 1 }), {
          default: [],
          description:
            'Environment variables passed to language servers on top of the base set (PATH, HOME, USER, LANG, LC_*, TERM, temp directories and a few more); every other variable is withheld. Ignored in a project file.',
        }),
        servers: Type.Object(
          {
            go: serverCommand('Go'),
            java: serverCommand('Java'),
            lua: serverCommand('Lua'),
            python: serverCommand('Python'),
            ruby: serverCommand('Ruby'),
            rust: serverCommand('Rust'),
            svelte: serverCommand('Svelte'),
            typescript: serverCommand('TypeScript'),
          },
          {
            additionalProperties: false,
            default: {},
            description:
              'Language -> the command that starts its server instead of the built-in choice, as argv, e.g. {"typescript": ["typescript-language-server", "--stdio"]}. Ignored in a project file.',
          },
        ),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'Language servers: hover, definitions and symbols as lsp_* tools, and their diagnostics in the diagnostics tool and settle checks.',
      },
    ),
    git: Type.Object(
      {
        enabled: Type.Boolean({
          default: true,
          description:
            'Whether the git tools are offered to the model (takes effect on /reload).',
        }),
        maxOutputBytes: Type.Integer({
          minimum: 1024,
          default: 20_000,
          description:
            'The most bytes of git output a git tool returns to the model; longer output is cut and says so.',
        }),
        maxLines: Type.Integer({
          minimum: 10,
          default: 400,
          description:
            'The most lines of git output a git tool returns to the model; longer output is cut and says so.',
        }),
        commit: Type.Object(
          {
            confirm: Type.Union(
              [Type.Literal('always'), Type.Literal('never')],
              {
                default: 'always',
                description:
                  'always: git_commit asks the user before it commits. never: it commits without asking. Ignored in a project file.',
              },
            ),
          },
          {
            additionalProperties: false,
            default: {},
            description: 'git_commit: whether the user confirms each commit.',
          },
        ),
        rebase: Type.Object(
          {
            backupRefs: Type.Boolean({
              default: true,
              description:
                'Record a backup ref (refs/<app>/backup/<branch>/<time>) before git_rebase onto_base, so undo can restore the branch.',
            }),
          },
          {
            additionalProperties: false,
            default: {},
            description: 'git_rebase: backups before a rebase.',
          },
        ),
        finish: Type.Object(
          {
            checks: Type.String({
              default: '',
              description:
                'The shell command that runs the project checks in a Task worktree before git_worktree finish lands it, through the bash tool. Empty: finish stops and asks the agent to run the checks and pass checked: true.',
            }),
          },
          {
            additionalProperties: false,
            default: {},
            description:
              'git_worktree finish: the checks that must pass before landing.',
          },
        ),
        worktree: Type.Object(
          {
            enabled: Type.Boolean({
              default: true,
              description:
                'Whether the worktree tools (git_worktree) are offered to the model (takes effect on /reload).',
            }),
            dir: Type.String({
              minLength: 1,
              default: '.worktrees',
              description:
                'The directory, relative to the main checkout, that holds Task worktrees. It must be git-ignored; a path that leaves the main checkout is refused.',
            }),
            branchPrefix: Type.String({
              default: '',
              description:
                'Put before the slug to name a Task worktree branch, e.g. "task/".',
            }),
            setup: Type.String({
              default: '',
              description:
                'The shell command run in a new Task worktree through the bash tool, so the safety gate checks it. Empty: scripts/setup.sh when the new worktree has an executable one, after the user confirms (skipped without a UI), else nothing. Ignored in a project file.',
            }),
          },
          {
            additionalProperties: false,
            default: {},
            description:
              'git_worktree: creates, lists, reports and removes Task worktrees, one git worktree and branch per task.',
          },
        ),
      },
      {
        additionalProperties: false,
        default: {},
        description:
          'The git tools: read-only queries of the repository and Task worktrees, with output capped for the model.',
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
export type ReferencesOptions = ToolsOptions['references'];
export type SettleCheckOptions = ToolsOptions['settle_check'];
export type GitOptions = ToolsOptions['git'];
export type WorktreeOptions = ToolsOptions['git']['worktree'];
export type CommitOptions = ToolsOptions['git']['commit'];
export type RebaseOptions = ToolsOptions['git']['rebase'];
export type FinishOptions = ToolsOptions['git']['finish'];
export type LspOptions = ToolsOptions['lsp'];

declare module '@devastion/config' {
  interface ExtensionConfigs {
    tools: Static<typeof schema>;
  }
}
