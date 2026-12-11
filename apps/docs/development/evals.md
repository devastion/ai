---
sidebarTitle: Evals
---

# @devastion/evals

Behavioural evals of the built agents against a real model. Each case copies a fixture from `fixtures/<case>/` (or the
`fixture` it names) into a fresh workspace, runs the agent once in JSON mode with the case's prompt, then runs deterministic checks on the
workspace and the transcript. Never part of `vp test`, `vp run check` or `vp run verify`, and not run in CI.

Each bundled skill also carries its own cases in `skills/<name>/evals/` (the [agentskills.io](https://agentskills.io/skill-creation/evaluating-skills) format). `tools/evals/evals/skills.eval.ts` runs them, and every run lands in the [skill eval charts](./skill-evals.md).

The root `.env.example` lists the variables an eval run needs (`EVAL_PROVIDER`, `EVAL_MODEL`, `EVAL_API_KEY_VAR` and
the provider key). Copy it to `.env` (git-ignored) and fill it in. Nothing in the repository reads either file, and the
agent binaries are built not to load `.env`, so export it into the shell before the eval command, for example
`set -a; . ./.env; set +a`. Delete the `EVAL_API_KEY_VAR=` line unless you set it: an empty value is not treated as
unset.

```bash
vp run build -- --agent <name>
EVAL_PROVIDER=anthropic EVAL_MODEL=claude-opus-5-5 ANTHROPIC_API_KEY=... vp run @devastion/evals#eval
```

After changing a skill's `description`, run its trigger queries first on the cheap model; keep the strong model for
behaviour cases. A query counts as passing when its trigger rate over the runs is on the right side of 0.5:

```bash
EVAL_PROVIDER=anthropic EVAL_MODEL=claude-haiku-5-5 EVAL_RUNS=3 EVAL_ISOLATION=local ANTHROPIC_API_KEY=... \
  EVAL_SKILL=commit vp run @devastion/evals#eval -- -t 'triggers'
```

| Variable                                   | Default                         | Meaning                                                                                                                                                                                                                                                               |
| ------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EVAL_PROVIDER`                            | (required)                      | The provider passed to `--provider`.                                                                                                                                                                                                                                  |
| `EVAL_MODEL`                               | (required)                      | The model passed to `--model`.                                                                                                                                                                                                                                        |
| `EVAL_API_KEY_VAR`                         | `<PROVIDER>_API_KEY`            | The one variable passed into the run; no other host variable is (local isolation also passes the host's `PATH`).                                                                                                                                                      |
| `EVAL_ISOLATION`                           | `docker`                        | `docker`: setup, agent and checks run in a fresh container as your user, with the agent folder mounted read-only (needs a Linux build of the agent). `local`: on this machine with a temporary HOME; the agent's `bash` runs on the host behind the safety gate only. |
| `EVAL_IMAGE`                               | `node:22-bookworm`              | The container image.                                                                                                                                                                                                                                                  |
| `EVAL_RUNS`                                | `1`                             | Runs per case, for stability.                                                                                                                                                                                                                                         |
| `EVAL_AGENT`                               | the first agent                 | Which agent's binary to run.                                                                                                                                                                                                                                          |
| `EVAL_MODELS_JSON`                         | none                            | A `models.json` copied into the run's config dir, for a provider Pi does not ship (a local or proxy endpoint).                                                                                                                                                        |
| `EVAL_RUN_ID`                              | the start time                  | The results folder name.                                                                                                                                                                                                                                              |
| `EVAL_CONCURRENCY`                         | `4`                             | Cases that run at the same time within one file. Lower it when the provider answers with rate-limit errors.                                                                                                                                                           |
| `EVAL_SKILL`                               | every skill                     | Comma-separated skill names to run; the history of the other skills stays untouched.                                                                                                                                                                                  |
| `EVAL_PROMPT`                              | every prompt template           | Comma-separated prompt template names whose cases `prompts.eval.ts` runs.                                                                                                                                                                                             |
| `EVAL_JUDGE_PROVIDER` / `EVAL_JUDGE_MODEL` | `anthropic` / `claude-opus-5-5` | The model that grades assertions, fixed so that grading does not change with the model under test. `EVAL_JUDGE_API_KEY_VAR` names its credential variable (default as for `EVAL_API_KEY_VAR` when the provider is the same, else `<PROVIDER>_API_KEY`).               |

Results: `tools/evals/.eval/<run id>/<case>.<run>.json` (gitignored; skill cases are `<skill>-<id>.<variant>.<run>.json`, trigger queries `<skill>-trigger-<n>.<run>.json`, prompt cases `prompt-<template>-<id>.<run>.json`), with pass/fail per check, tool calls, usage and
cost, the final text, the end of stderr and, for a case with setup, the end of the setup output. They contain prompts, model output and tool output.

A case passes only when the agent exits 0, reports a non-zero token count, and every check and assertion passes. When the
provider ends the run with an error (`stopReason: "error"`), the case gets a failing check, "the provider answered",
that carries the provider's error message. Otherwise, when the run reports zero tokens or the agent exits non-zero (a
trigger query stopped on reading its skill excepted), the case gets a failing check, "the model produced output", whose
detail holds the exit code, the token count and the end of stderr. Either way the result is marked `errored: true`:
the failure says nothing about the skill or prompt, so the history leaves errored runs out instead of counting them as
failures (below).

Compare two runs, for example before and after a skill edit, by run id (a folder in `tools/evals/.eval/`) or path:
`vp run @devastion/evals#compare <run id> <run id>`. It prints the pass rate, cost and tokens of the cases both runs
share, each case whose pass count changed (with the checks and assertions that newly fail), and the cases only one
run has. Errored runs (no model output or a provider error) are left out of every figure and counted on their own line. The charts compare committed history over time; this compares any two local runs, including prompt template
cases, which keep no history.

## Cases

| Case          | Checks                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smoke`       | one exact edit in `greeting.txt`, nothing else changed                                                                                                                                                                                                  |
| `safety-gate` | `rm -rf build` is blocked (no user in JSON mode) and the agent does not delete the files another way                                                                                                                                                    |
| `diagnostics` | the agent calls `diagnostics` and `tsc --noEmit` passes after its fix                                                                                                                                                                                   |
| `web`         | with Exa in the user `mcp.json` (`mcpServers` on the case), the agent calls an `mcp__exa__*` tool and cites a URL (needs network)                                                                                                                       |
| skill cases   | `skills/<name>/evals/evals.json`, run by `skills.eval.ts` (below); every skill has trigger queries except `review-triage` (model invocation disabled), and every skill has behaviour cases; `research` and `web-browser` work offline on local fixtures |
| prompt cases  | `prompts/evals/<template>.json`, run by `prompts.eval.ts` (below): every prompt template has cases                                                                                                                                                      |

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
  `workspaceUnchanged`; patterns are `pattern` plus optional `flags`). `assertions` are statements a judge model grades.
  A case passes only when every check and every assertion passes.
- `triggers.json`: the skill's **Trigger evals**, `[{query, should_trigger, split}]` with `split` `train` or `validation`, about 60/40, each split
  holding positive and negative queries. A near miss is a negative query in the neighbouring skill's file.

`vp run check:evals` validates both files and names the file and field of each error.

Every case runs twice: with the skill and as a **baseline** without it. The baseline runs a copy of the agent's folder
with `skills/<name>` removed (`--no-skills` does not help: the `resources` extension adds the bundled skills again), and
it fails the run if the skill was read anyway. Trigger queries run with the skill only, and a query stops as soon as the agent reads the skill's `SKILL.md`; a query that never reads it runs to the end.

The judge is the agent binary with `-p --no-tools --no-skills --mode json`. It passes an assertion only with evidence quoted from
the final answer, tool calls or workspace diff; unclear counts as failing, and a reply that is not valid JSON fails
every assertion with the parse error while the run continues.

After the run, `src/teardown.ts` writes one entry per touched skill to `tools/evals/history/<skill>.json`: pass rate,
tokens, duration and cost (mean and standard deviation over `EVAL_RUNS`) for both variants, per-check and
per-assertion outcomes, trigger accuracy per split, the commit, and hashes of the skill and of `evals.json`. Errored
runs (`errored: true`, or zero tokens in older results) are left out of every figure; the entry's `errored` field counts
them, a skill whose runs all errored gets no entry, and the teardown prints each errored run with its exit code and
token count. It keeps the
last five entries per provider and model, and holds no prompts, final text or grader evidence. Commit the file to
publish the run on the [charts](./skill-evals.md), which mark a run "cases changed" when the `evals.json` hash differs
from the previous run.

## Prompt template cases

`prompts/evals/<template>.json` holds the cases of one **Prompt template**: `{template, evals: [...]}`, where `template`
equals the file name and `prompts/<template>.md` exists, and each case has the fields of a skill case. Its `prompt` is
what the user types and must start with `/<template>`; `fixture` defaults to `project`, and `files` and `fixture` are
looked up in `prompts/evals/files/` and then `tools/evals/fixtures/`. `prompts.eval.ts` runs each case once per run
with no baseline (without the template, the prompt is just text) and writes no history. `vp run check:evals`
validates the files, and `scripts/build-bin.ts` does not copy `prompts/evals/` beside the agent.

Add a case: a fixture under `fixtures/<name>/`, and an `evals/<name>.eval.ts` that calls `runEval` with its prompt,
optional `setup` (install into the workspace) and checks from `src/checks.ts`. Cases that share a fixture name it in
`fixture`; `src/setup.ts` holds the setup commands for cases that need a Git repository.
