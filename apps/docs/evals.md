# Skill evaluations

`apps/evals/` provides the CLI for running live model sessions against domain resources; the engine lives in `packages/evals/`. It
answers three questions:

- **Quality:** are answers better with the skill loaded than without it?
- **Triggers:** does the model select the skill when it should, and only then?
- **Description:** would a different `description` select the skill more
  accurately?

Runs spend model tokens. Before a run starts, the CLI prints the planned number
of sessions. Guided mode in a terminal also asks for confirmation. Flag-driven
runs print the budget and start without asking.

## Running

```sh
pnpm run evals                                   # guided mode in a terminal
pnpm run evals run test-design --model anthropic/claude-sonnet-5-5
pnpm run evals run --all
pnpm run evals run unslop --component references
pnpm run evals triggers test-design --repetitions 5
pnpm run evals improve test-design --iterations 3 --seed 1
```

| Command       | Arguments                                                               | Does                                                        |
| ------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| `run`         | `<skill>` or `--all`; `--model`; `--component instructions\|references` | Compares answers with and without the skill                 |
| `triggers`    | `<skill>` or `--all`; `--model`; `--repetitions`                        | Measures automatic skill selection                          |
| `improve`     | `<skill>`; `--model`; `--repetitions`; `--iterations`; `--seed`         | Tests alternative descriptions without editing the skill    |
| `report`      | `<run>`                                                                 | Regenerates the HTML report of a saved run, offline         |
| `compare`     | `<baseline> <candidate>`                                                | Compares two saved runs, offline                            |
| `matrix`      | `<run>`                                                                 | Prints selection matrices for a `triggers` or `improve` run |
| `interactive` |                                                                         | Guided setup or recent reports (terminal only)              |

- `--model` takes `provider/id`. It defaults to `EVAL_MODEL`. In a terminal
  the CLI asks when neither is set.
- `--component` compares the full skill with a version missing its
  instructions, or missing its `references/` directory. It needs a single skill.
  `references` needs a non-empty `references/` directory.
- `--repetitions` is 1–25 (default 3). `--iterations` is 1–10 (default 3).
  `--seed` is an unsigned 32-bit integer (default 1).
- `pnpm run evals --help` prints usage. Running without arguments outside a
  terminal does the same.

Inside Pi, the `/evals` command from the `harness` domain runs the same
harness and browses saved reports. See [Domain catalog › harness](./agent/catalog.md#harness).

## Fixtures

Each skill keeps its cases next to `SKILL.md`. The formats are described in
[Domains › Layout](./agent/packages.md#layout).

- `evals.json` drives `run`. Each case's `prompt` is answered with and without
  the skill. A grader model checks each answer against `expected_output` and
  records a pass or fail with evidence.
- `triggers.json` drives `triggers` and `improve`. Each query is repeated, and
  the majority decides whether the skill was selected. A tie, or any attempt
  that did not finish, makes the case inconclusive. Scores are precision, recall
  and F1 over decided cases.

`improve` splits the trigger cases into training and held-out sets with a
seeded hash. It rewrites the description only in a staged copy. It recommends a
candidate only when held-out F1 improves and no new failures appear. It needs at
least two queries per label.

Skills in every registered domain are discovered. Project-local skills in
`.pi/skills/` are not evaluated.

## How a run works

- **Quality.** Each case runs two solver sessions in parallel, one with the
  skill and one without. The order is flipped on odd case indexes. One grader
  session scores both answers blind.
- **Triggers.** The solver gets only a `read` tool limited to the staged skill
  files. A skill counts as selected when its `SKILL.md` is read.
- **Improve.** Candidate descriptions are tested on the training split, then
  checked on the held-out split.

## Isolation

Each run copies the skills into a temporary `agent-skill-evals-*` workspace and
runs every session as one `agent` process in headless mode
(`agent --print --mode json --no-session --no-bundled ...`). `AGENT_BIN` names
the binary; the default is `agent` on `PATH`, for example installed from the
`agent` repository's flake. Each report records `agent --version`.

Sessions load no bundled or user resources (`--no-bundled`, `--no-extensions`,
`--no-skills`, `--no-context-files`, a fresh `--agent-dir` with compaction,
retries and cache warming turned off), only the staged skills (`--skill`), and
can read only the staged fixture files (`--tools read --read-allow ...`, or
`--no-tools`). Each case allows up to six solver turns; a run past that, past
`EVAL_TIMEOUT_MS`, or cancelled, is stopped with SIGTERM, then SIGKILL after 2
seconds. Concurrency is capped by `EVAL_CONCURRENCY`. Provider requests retry
`EVAL_MAX_RETRIES` times (staged as `retry.provider.maxRetries`); the output
token cap is the provider default of `agent`.

### Credentials

Credentials come from environment variables only: `agent` runs with an empty
agent directory, so its logins and stored credentials are not used.

- Providers use their usual key variable, such as `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY` or `GEMINI_API_KEY`; Amazon Bedrock uses
  `AWS_BEARER_TOKEN_BEDROCK`.
- A missing key fails each session with `agent`'s error message.
- Node loads the repository's `.env` through `--env-file-if-exists`. In a
  terminal, the CLI can ask for a missing key and save it to `.env`.

### Child process from Pi

When started from Pi, the harness runs in a child process (`packages/evals/worker.ts`).
The parent passes only an allowlist of variables: `PATH`, `TMPDIR`, `EVAL_*`,
`*_API_KEY`, `HF_TOKEN`, `COPILOT_GITHUB_TOKEN`, Anthropic auth tokens, AWS
Bedrock and region settings, Google Cloud project and location, and
`AZURE_OPENAI_RESOURCE_NAME`. The worker re-derives the plan and refuses to run
if the options, session budget, limits, concurrency, staged instructions, assets or references differ from the approved snapshot. The parent sends SIGTERM on cancel or
deadline, then SIGKILL after 5 seconds.

## Settings

| Variable           | Default | Range                                                 |
| ------------------ | ------- | ----------------------------------------------------- |
| `EVAL_MODEL`       |         | `provider/id`, or an id combined with `EVAL_PROVIDER` |
| `EVAL_PROVIDER`    |         |                                                       |
| `EVAL_REPETITIONS` | 3       | 1–25                                                  |
| `EVAL_ITERATIONS`  | 3       | 1–10                                                  |
| `EVAL_SEED`        | 1       | unsigned 32-bit integer                               |
| `EVAL_CONCURRENCY` | 4       | 1–64                                                  |
| `EVAL_TIMEOUT_MS`  | 60000   | 5000–600000                                           |
| `EVAL_MAX_RETRIES` | 2       | 0–10                                                  |
| `AGENT_BIN`        | `agent` | path to the `agent` CLI                               |

Usage and timing come from each session's JSON event stream. Evals export no
traces.

## Results

Saved runs go to `apps/docs/evals/results/<id>/`:

- `results.json` uses schema version 1. If the report exceeds 64 MiB, `results.full.json` preserves the full evidence and `results.json` contains a labeled summary without answers, read lists or grading explanations. If even the case metadata exceeds the limit, the summary omits cases and the run reports incomplete unless cancelled.
- Standalone runs also write `report.html`. For runs started from Pi, create HTML later with `pnpm run evals report <id>`. The viewer and comparison commands use `results.json`, not the full archive.

Use the id with `report`, `compare` and `matrix`. The results directory must not
be a symlink.

Git ignores `apps/docs/evals/results/`. Keep these reports private because
they can contain prompts and model responses.

## Exit codes

| Code | Meaning                          |
| ---- | -------------------------------- |
| 0    | Complete                         |
| 1    | Incomplete, or the runner failed |
| 130  | Cancelled                        |

## Modules

| File             | Role                                                               |
| ---------------- | ------------------------------------------------------------------ |
| `cli.ts`         | Argument parsing, validation and dispatch                          |
| `config.ts`      | `EVAL_*` settings and session limits                               |
| `fixtures.ts`    | Skill discovery, fixture validation and the results directory      |
| `stage.ts`       | Staged skill workspaces and SKILL.md frontmatter checks            |
| `agent.ts`       | Headless `agent` sessions: arguments, event stream, kill on limits |
| `runner.ts`      | Session budget types, concurrency limit, interrupts                |
| `quality.ts`     | The `run` suite and grading                                        |
| `triggers.ts`    | The `triggers` suite and scoring                                   |
| `improve.ts`     | The `improve` suite                                                |
| `live.ts`        | Plans, approval hash and orchestration of a live run               |
| `report.ts`      | Saving results and rendering HTML reports                          |
| `analysis.ts`    | Saved-run schema, usage totals, comparisons and selection matrices |
| `interactive.ts` | Terminal prompts for guided mode                                   |
| `workbench.ts`   | Starts `worker.ts` for `/evals` and reads its NDJSON output        |
| `worker.ts`      | Child process entry point                                          |

## Regression tests

`pnpm run test` runs without model credentials. It covers shared UI behavior,
Vim keymaps, `/verify` dispatch, skill loading, fixture validation, and saved-run
comparisons. The repository test workflow runs these tests and the TypeScript
compiler on pull requests and pushes to `main`.

For a model comparison, make a baseline run from the reference revision and a
candidate run from the proposed revision. Use the same model, fixtures, and
evaluation limits for both. Keep the revision and run ID together. Use
`pnpm run evals compare <baseline-id> <candidate-id>` to review new failures,
new passes, inconclusive cases, and recorded usage. A successful command exit
means that the run completed. Read the verdicts to see which cases passed.
