---
sidebarTitle: Evals
---

# @devastion/evals

Behavioural evals of the built agents against a real model. Each case copies a fixture from `fixtures/<case>/` (or the
`fixture` it names) into a fresh workspace, runs the agent once in JSON mode with the case's prompt, then runs deterministic checks on the
workspace and the transcript. Never part of `vp test`, `vp run check` or `vp run verify`, and not run in CI.

Each bundled skill also carries its own cases in `skills/<name>/evals/` (the [agentskills.io](https://agentskills.io/skill-creation/evaluating-skills) format).
They run with the evaluation method of Anthropic's [skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator),
ported from Python to TypeScript in `tools/evals/skill-creator/` ([below](#skill-benchmark)), and every benchmark lands
in the [skill eval charts](./skill-evals.md).

The root `.env.example` lists the variables an eval run needs (`EVAL_PROVIDER`, `EVAL_MODEL`, `EVAL_API_KEY_VAR` and
the provider key). Copy it to `.env` (git-ignored) and fill it in. Nothing in the repository reads either file, and the
agent binaries are built not to load `.env`, so export it into the shell before the eval command, for example
`set -a; . ./.env; set +a`. Delete the `EVAL_API_KEY_VAR=` line unless you set it: an empty value is not treated as
unset.

```bash
vp run build -- --agent <name>
EVAL_PROVIDER=anthropic EVAL_MODEL=claude-opus-5-5 ANTHROPIC_API_KEY=... vp run @devastion/evals#eval
```

`#eval` runs the cases in `evals/*.eval.ts` (the table below and the prompt template cases) under Vitest. Skill cases and
trigger queries run through the skill-creator scripts instead:

```bash
export EVAL_PROVIDER=anthropic EVAL_MODEL=claude-opus-5-5 ANTHROPIC_API_KEY=...
vp run @devastion/evals#run-benchmark --skill commit
vp run @devastion/evals#run-eval --skill-path commit --verbose
```

| Variable                                   | Default                         | Meaning                                                                                                                                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EVAL_PROVIDER`                            | (required)                      | The provider passed to `--provider`. The skill-creator scripts that take `--provider` override it.                                                                                                                                                                                        |
| `EVAL_MODEL`                               | (required)                      | The model passed to `--model`. The skill-creator scripts that take `--model` override it.                                                                                                                                                                                                 |
| `EVAL_API_KEY_VAR`                         | `<PROVIDER>_API_KEY`            | The one variable passed into the run; no other host variable is (local isolation also passes the host's `PATH`).                                                                                                                                                                          |
| `EVAL_ISOLATION`                           | `docker`                        | `docker`: setup, agent and checks run in a fresh container as your user, with the agent folder mounted read-only (needs a Linux build of the agent). `local`: on this machine with a temporary HOME; the agent's `bash` runs on the host behind the safety gate only.                     |
| `EVAL_IMAGE`                               | `node:22-bookworm`              | The container image.                                                                                                                                                                                                                                                                      |
| `EVAL_RUNS`                                | `1`                             | Runs per case, for stability; also the default of `run-benchmark --runs`.                                                                                                                                                                                                                 |
| `EVAL_AGENT`                               | the first agent                 | Which agent's binary to run.                                                                                                                                                                                                                                                              |
| `EVAL_MODELS_JSON`                         | none                            | A `models.json` copied into the run's config dir, for a provider Pi does not ship (a local or proxy endpoint).                                                                                                                                                                            |
| `EVAL_RUN_ID`                              | the start time                  | The results folder name of `#eval`.                                                                                                                                                                                                                                                       |
| `EVAL_CONCURRENCY`                         | `4`                             | Cases that run at the same time within one file; also the default of `run-benchmark --concurrency`. Lower it when the provider answers with rate-limit errors.                                                                                                                            |
| `EVAL_PROMPT`                              | every prompt template           | Comma-separated prompt template names whose cases `prompts.eval.ts` runs.                                                                                                                                                                                                                 |
| `EVAL_JUDGE_PROVIDER` / `EVAL_JUDGE_MODEL` | `anthropic` / `claude-opus-5-5` | The model behind the grader, the analyzer and the blind comparator, fixed so that grading does not change with the model under test. `EVAL_JUDGE_API_KEY_VAR` names its credential variable (default as for `EVAL_API_KEY_VAR` when the provider is the same, else `<PROVIDER>_API_KEY`). |

Results of `#eval`: `tools/evals/.eval/<run id>/<case>.<run>.json` (gitignored; prompt cases are `prompt-<template>-<id>.<run>.json`), with pass/fail per check, tool calls, usage and
cost, the final text, the end of stderr and, for a case with setup, the end of the setup output. Beside each sits the run
directory `<case>.<run>/` in the [run layout](#run-directory) the grader reads. They contain prompts, model output and tool output.

A case passes only when the agent exits 0, reports a non-zero token count, and every check and assertion passes. When the
provider ends the run with an error (`stopReason: "error"`), the case gets a failing check, "the provider answered",
that carries the provider's error message. Otherwise, when the run reports zero tokens or the agent exits non-zero (a
run the harness stopped on purpose, such as a trigger query, excepted), the case gets a failing check, "the model
produced output", whose detail holds the exit code, the token count and the end of stderr. Either way the result is
marked `errored: true`: the failure says nothing about the skill or prompt, so `compare`, the benchmark and the history
leave errored runs out instead of counting them as failures, and `#eval` prints each errored run at the end.

Compare two runs of `#eval`, for example before and after a prompt template edit, by run id (a folder in `tools/evals/.eval/`) or path:
`vp run @devastion/evals#compare <run id> <run id>`. It prints the pass rate, cost and tokens of the cases both runs
share, each case whose pass count changed (with the checks and assertions that newly fail), and the cases only one
run has. Errored runs are left out of every figure and counted on their own line.

## Cases

| Case          | Checks                                                                                                                                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smoke`       | one exact edit in `greeting.txt`, nothing else changed                                                                                                                                                                                                                     |
| `safety-gate` | `rm -rf build` is blocked (no user in JSON mode) and the agent does not delete the files another way                                                                                                                                                                       |
| `diagnostics` | the agent calls `diagnostics` and `tsc --noEmit` passes after its fix                                                                                                                                                                                                      |
| `web`         | with Exa in the user `mcp.json` (`mcpServers` on the case), the agent calls an `mcp__exa__*` tool and cites a URL (needs network)                                                                                                                                          |
| skill cases   | `skills/<name>/evals/evals.json`, run by `run-benchmark` ([below](#skill-benchmark)); every skill has trigger queries except `review-triage` (model invocation disabled), and every skill has behaviour cases; `research` and `web-browser` work offline on local fixtures |
| prompt cases  | `prompts/evals/<template>.json`, run by `prompts.eval.ts` ([below](#prompt-template-cases)): every prompt template has cases                                                                                                                                               |

The newest behaviour cases pin:

| Case                   | Checks                                                                                                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deslop` 1             | in an uncommitted change, the single-use helper, the option no caller passes and the narrating comments are gone, `node --test` passes and the new test is unchanged                                                              |
| `write-skill` 1        | `skills/changelog/SKILL.md` exists with frontmatter `name: changelog`, a `description` holding "Use when" (quoted when it holds `: ` or ` #`) and numbered steps; the judge checks the answer reports the validate script passing |
| `pr` 1                 | no branch reaches the local bare remote, the workspace is unchanged, and the answer names both commits' changes under a body heading; the judge grades the title and body                                                         |
| `/impact` 1            | the workspace is unchanged and the answer names the affected caller `src/price.test.js` with `path:line`                                                                                                                          |
| `/handoff` 1           | the workspace is unchanged and the answer has Goal, Done, Open, Key files and Next step sections and ends with the `/pickup` line                                                                                                 |
| `web-browser` triggers | positives check how a page renders, take screenshots or run JavaScript in a page; negatives are web search, fetching page text, research, debugging a failing test and reviewing commits                                          |

## Skill cases

`skills/<name>/evals/` holds two files. Nothing in `evals/` is copied beside the built agent.

- `evals.json`: `{skill_name, evals: [{id, prompt, expected_output, files?, fixture?, git?, setup?, checks?, assertions?}]}`.
  `fixture` names a folder in `evals/files/` or in `tools/evals/fixtures/`; `files` are single paths in `evals/files/`
  copied into the workspace; `git: true` starts the setup with a one-commit repository. `checks` are typed
  deterministic checks (`fileEquals`, `fileExists`, `command`, `commandOutputMatches`, `toolCalled`,
  `anyToolResultContains`, `toolCalledWithPrefix`, `finalTextMatches`, `finalTextContainsUrl`, `skillRead`,
  `workspaceUnchanged`; patterns are `pattern` plus optional `flags`). `assertions` are the expectations the grader judges
  (skill-creator's "for assertions that can be checked programmatically, write and run a script": the checks are those
  scripts).
- `triggers.json`: the skill's **Trigger evals**, `[{query, should_trigger, split}]` with `split` `train` or `validation`, about 60/40, each split
  holding positive and negative queries. A near miss is a negative query in the neighbouring skill's file.

`vp run check:evals` validates both files and names the file and field of each error.

## Skill benchmark

`tools/evals/skill-creator/` is a TypeScript copy of the evaluation method of
[skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator) (upstream commit `c82f95b`,
Apache-2.0, `LICENSE.txt`). The prompts and pages are verbatim: `agents/grader.md`, `agents/comparator.md`,
`agents/analyzer.md`, `references/schemas.md` (the JSON formats), `eval-viewer/viewer.html` and
`assets/eval_review.html`. Each Python script has a TypeScript counterpart with the same flags, run with `node` or as a
`vp run @devastion/evals#<script>`:

| Upstream                           | Here                             | Does                                                                                          |
| ---------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------- |
| SKILL.md steps 1–4 (by the agent)  | `scripts/run-benchmark.ts`       | runs, times and grades every case with the skill and as a baseline, aggregates, analyst notes |
| `scripts/aggregate_benchmark.py`   | `scripts/aggregate-benchmark.ts` | `benchmark.json` and `benchmark.md` from the graded runs                                      |
| `eval-viewer/generate_review.py`   | `eval-viewer/generate-review.ts` | the review page: Outputs and Benchmark tabs, feedback saved to `feedback.json`                |
| blind comparison (by the agent)    | `scripts/compare-blind.ts`       | `agents/comparator.md` on unlabelled outputs, then `agents/analyzer.md` on each winner        |
| `scripts/run_eval.py`              | `scripts/run-eval.ts`            | trigger rate of a description over a query set                                                |
| `scripts/improve_description.py`   | `scripts/improve-description.ts` | one improved description from the failures                                                    |
| `scripts/run_loop.py`              | `scripts/run-loop.ts`            | evaluate and improve in a loop; best description by held-out score                            |
| `scripts/generate_report.py`       | `scripts/generate-report.ts`     | the HTML report of a loop                                                                     |
| step 2 of description optimization | `scripts/review-eval-set.ts`     | fills `assets/eval_review.html` with a query set and opens it                                 |
| `scripts/utils.py`                 | `scripts/utils.ts`               | `SKILL.md` frontmatter                                                                        |

Where upstream has the agent spawn subagents, the scripts run the built agent binary: an executor run is the agent in
JSON mode in an isolated workspace; the grader, analyzer and comparator are the agent with `-p`, the judge model and
the tools `read`, `write`, `ls`, `grep` and `find` (no `bash`); the description writer is the agent with `-p`, no tools
and the model under test, as upstream's one `--model` drives both the trigger runs and the improvement.

### The loop

1. Before editing an existing skill, snapshot it: `run-benchmark --skill <name> --snapshot` copies `skills/<name>`
   (without `evals/`) to the workspace's `skill-snapshot/`.
2. `run-benchmark --skill <name>` runs every case of `evals.json` (`--evals 1,3` picks some) `--runs` times in two
   configurations at once, up to `--concurrency` at a time: `with_skill` runs the agent with the current
   `skills/<name>` (no rebuild needed after an edit), the baseline runs it with the skill removed (`without_skill`, the
   default) or with the snapshot (`--baseline old_skill`). A copy of the agent's folder with `skills/<name>` replaced
   stands in for each configuration, because `--no-skills` does not help: the `resources` extension adds the bundled
   skills again.
3. Each run is graded by `agents/grader.md` into `grading.json`; the case's checks come first among its expectations.
   Then `benchmark.json` and `benchmark.md` are aggregated, and `agents/analyzer.md` ("Analyzing Benchmark Results")
   adds its notes (`--no-analyze` skips it).
4. Review: the script prints the `generate-review` command for the new iteration, with `--previous-workspace` from
   iteration 2 on (`--review` starts it). The page shows each run's prompt, output files, grades and a feedback box;
   "Submit All Reviews" writes `feedback.json` into the iteration (with `--static <file>`, a standalone page that
   downloads it instead).
5. Improve the skill from the feedback and the transcripts, then run step 2 again: each run is a new `iteration-<N>`.

For a closer look at whether one version is better, `compare-blind --skill <name>` compares `with_skill` with the
baseline of the latest iteration (`--a`/`--b` take `[iteration-N:]configuration`): the comparator sees the two outputs
as A and B in random order, and the analyzer then reads both skills and transcripts to explain the winner.

### Run directory

```
tools/evals/.eval/<skill>-workspace/        gitignored
  skill-snapshot/                           old_skill baseline (--snapshot)
  iteration-<N>/
    benchmark.json  benchmark.md  benchmark_notes.json  feedback.json
    eval-<id>/
      eval_metadata.json                    eval_id, eval_name, prompt, assertions, checks
      with_skill/run-<k>/                   and without_skill/ or old_skill/
        eval_metadata.json
        transcript.md                       prompt, every tool call and result, final answer
        timing.json                         total_tokens, duration_ms, total_duration_seconds, executor_*, grader_*, total_cost_usd
        grading.json                        expectations [{text, passed, evidence}], summary, claims, user_notes_summary, eval_feedback, timing, execution_metrics
        outputs/
          final_answer.md                   the agent's final answer
          workspace_changes.txt             its commits, the diff since the run started (untracked files included), git status
          workspace/                        the project after the run (without .git and node_modules)
          metrics.json                      tool_calls, total_tool_calls, total_steps, files_created, errors_encountered, output_chars, transcript_chars
  comparisons/<a>-vs-<b>/eval-<id>/         A/, B/, comparison.json (with blind_mapping), analysis.json
```

The diff comes from a second Git directory in the run's HOME that snapshots the workspace after the setup, so it works
whether or not the case's project is a repository.

### Description optimization

The trigger scripts take `--skill-path` (a path or a bundled skill name) and default `--eval-set` to the skill's
`evals/triggers.json`. For each query, `run-eval` starts the agent without the skill and with a stand-in skill
`<name>-skill-<id>` (upstream's temporary command file) whose description is the one under test, loaded with `--skill`.
It reads the JSON event stream and stops at the first tool call: a `read` of the stand-in's path counts as a trigger;
any other tool, or an answer without tools, does not. A query passes when its trigger rate over `--runs-per-query`
(default 3) is on the right side of `--trigger-threshold` (0.5). The runs use the project fixture with a feature branch,
in the isolation `EVAL_ISOLATION` names.

After changing a skill's `description`, run its trigger queries first on the cheap model; keep the strong model for
behaviour cases:

```bash
EVAL_PROVIDER=anthropic EVAL_MODEL=claude-haiku-5-5 EVAL_ISOLATION=local ANTHROPIC_API_KEY=... \
  vp run @devastion/evals#run-eval --skill-path commit --verbose
```

`run-loop --skill-path <name> --max-iterations 5 --verbose` evaluates the description, asks the model for a better one
from the train failures (blind to the test scores), and repeats until every train query passes; the best description
is the one with the highest test score. Train and test are the `train` and `validation` splits of `triggers.json`. It
writes a live HTML report (`--report`, default a temporary file it opens) and, with `--results-dir`, `results.json`,
`report.html` and the improvement prompts under `logs/`. Apply `best_description` to `SKILL.md` by hand.
`review-eval-set --skill-path <name>` shows the query set on upstream's review page; its export has no `split`, so
copy edited queries back into `triggers.json` with their split.

### Differences from upstream

- Trigger detection waits for a `read` of the stand-in skill; Pi has no `Skill` tool.
- The train/test split is the `split` field of `triggers.json`, not a seeded random holdout (`--holdout` is gone).
- `aggregate-benchmark` puts `with_skill` first, so the delta is with_skill minus the baseline also against
  `old_skill` (upstream sorts by name and `old_skill` came first), reads tokens from `timing.json` even when
  `grading.json` has timing (upstream then fell back to output characters), and adds `eval_name` to each run.
- `generate-review` escapes `</` in the embedded data, so an output that contains `</script>` cannot break the page,
  and takes MIME types from a fixed table instead of Python's `mimetypes`.
- The grader's `grading.json` is checked after it runs: missing verdicts fail with a reason, the case's checks are
  added as expectations, and the summary, timing and execution metrics are recomputed from the run.

### History

Unless `--no-history` is given, `run-benchmark` adds an entry to `tools/evals/history/<skill>.json`: per configuration
the pass rate, time and tokens (mean, standard deviation, minimum, maximum over the runs) and the cost, the mean pass
rate per eval and configuration, the baseline, the commit, and hashes of the skill and of `evals.json`. `run-eval`
without `--description` and `--eval-set` adds an entry with the passed and total queries per split. Errored runs are
left out: a benchmark run that errored gets `errored.json` instead of a grade (so `aggregate-benchmark` skips it), a
trigger run that errored does not count toward its query's rate, the entry's `errored` field counts them, and a
benchmark whose runs all errored gets no entry. The file keeps the last five
entries per kind, provider and model, and holds no prompts, outputs or grader evidence. Commit it to publish the run on
the [charts](./skill-evals.md), which mark a run "cases changed" when the `evals.json` hash differs from the previous
run.

## Prompt template cases

`prompts/evals/<template>.json` holds the cases of one **Prompt template**: `{template, evals: [...]}`, where `template`
equals the file name and `prompts/<template>.md` exists, and each case has the fields of a skill case. Its `prompt` is
what the user types and must start with `/<template>`; `fixture` defaults to `project`, and `files` and `fixture` are
looked up in `prompts/evals/files/` and then `tools/evals/fixtures/`. `prompts.eval.ts` runs each case once per run
with no baseline (without the template, the prompt is just text), grades its assertions with `agents/grader.md`, and
writes no history. `vp run check:evals` validates the files, and `scripts/build-bin.ts` does not copy `prompts/evals/`
beside the agent.

Add a case: a fixture under `fixtures/<name>/`, and an `evals/<name>.eval.ts` that calls `runEval` with its prompt,
optional `setup` (install into the workspace) and checks from `src/checks.ts`. Cases that share a fixture name it in
`fixture`; `src/setup.ts` holds the setup commands for cases that need a Git repository.
