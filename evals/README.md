# skill-evals

Runs [agent-skills-eval](https://github.com/darkrishabh/agent-skills-eval) suites against the real pi agent. Each eval case runs pi twice in a fresh git-initialised temp workspace:

- `with_skill`: `pi --mode json --no-skills --skill <skill dir>`. The skill loads through pi's own mechanism; the upstream pasted-skill system message is never sent.
- `without_skill`: `pi --mode json --no-skills`.

A judge grades both runs. It sees the final assistant text, the workspace diff and pi's real tool calls. 

## Setup

```sh
pnpm install         # agent-skills-eval 0.1.1 (exact pin)
pnpm run typecheck
pnpm exec vitest run evals
```

Requires Node 26 (built-in TypeScript type stripping), git and pi on `PATH`.

## Run

```sh
pnpm run evals --root .pi/skills --model sonnet:high --judge-model haiku
pnpm run evals --root .pi/skills --include pi-extension --keep-workspaces
pnpm run evals --help
```

| Flag | Default | Notes |
|---|---|---|
| `--root` | required | Every skill under it with `evals/evals.json` runs |
| `--workspace` | `.skill-evals` | `iteration-N/` per run, report in `iteration-N/report/index.html` |
| `--model` / `--judge-model` | `sonnet:high` / same as `--model` | A warning is printed when they match |
| `--judge` | `pi` | `pi`: `pi --print` with tools, skills and extensions off, no extra key. `openai`: any OpenAI-compatible API via `--base-url`/`OPENAI_BASE_URL` and `OPENAI_API_KEY` (`--api-key-env` to change) |
| `--concurrency` | `2` | Eval cases in parallel; each case is 2 agent runs + 2 judge calls |
| `--extensions` | `none` | `none`, `default` (pi's normal discovery) or comma-separated paths |
| `--agent-dir` | inherit | Sets `PI_CODING_AGENT_DIR`, e.g. a minimal dir holding only auth |
| `--force-skill` | off | Prefixes the with_skill prompt with `/skill:<name>`: tests following, not triggering |
| `--no-diff` | off | Judge sees only the final text |
| `--runs` | `1` | Repeats the suite N times (an `iteration-N/` and report each) and prints a pass rate per case and mode. Triggering is probabilistic, so use 3+ before changing a description. A case passes a run when it has assertions and none fail. Cost scales linearly |
| `--timeout` | `600` | Seconds per pi run; the whole process group is killed |

Exit codes: `0` all runs completed (assertions may still fail), `1` at least one run errored (listed on stderr), `2` usage or setup error.

Cost: every eval case costs two full agent runs plus two judge calls. Start with a few cases per skill.

## Writing evals for pi

- `tool_assertions` match pi tool names: `read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`, plus extension tools.
- Check that the skill was triggered in every case where it should be:
  ```json
  { "type": "tool-arg-contains", "name": "read", "path": "path", "value": "SKILL.md" }
  ```
  It fails in `without_skill` by design; read it per mode in the report.
- Write `assertions` about workspace effects ("the diff adds a test under tests/"). The judge sees the diff.
- Eval `files` must be text. Binary files fail the run with an explicit error.
- `evals.json` `tools`, `tool_choice` and model `params` other than `thinking` have no effect; pi uses its own tools. One warning per key is printed.

## Context the agent runs with

`--no-skills` and `--no-extensions` do not stop pi loading `~/.pi/agent/AGENTS.md` or settings. By default evals measure your real global context; the report title records the extensions and agent dir used. Use `--agent-dir` for a clean context.

## Not yet verified against real pi 1.7.0

The test fixtures in `tests/fixtures/` are synthetic, built from the pi JSON docs. Before trusting results, capture one real run and compare:

```sh
echo "list the files" | pi --mode json --no-session --no-skills --skill .pi/skills/pi-extension > tests/fixtures/real.jsonl
```

Open items, each marked `VERIFY` in the code:

1. Assistant `message.content` part shape (`{ type: "text", text }`) and `usage` on `message_end` (`src/events.ts`).
2. `--skill` still loads when `--no-skills` is set (`src/argv.ts`).
3. `--thinking <level>` flag name (`src/argv.ts`).
4. pi exit codes; any non-zero is treated as an error (`src/pi-provider.ts`).
5. The `read` tool's argument is named `path` (affects the triggering assertion above).
6. `agent-skills-eval@0.1.1` is on npm; otherwise use `"github:darkrishabh/agent-skills-eval#9724511"`.

## Layout

```
run-evals.ts        CLI over evaluateSkills()
src/argv.ts         pi argv and prompt (pure)
src/runs.ts         pass-rate aggregation for --runs (pure)
src/events.ts       JSON event stream → text, tool calls, usage, error (pure)
src/jsonl.ts        LF-only JSONL splitter (pure)
src/workspace.ts    temp dir, safe attachment writes, base commit, diff
src/process.ts      spawn in own process group, timeout, Ctrl+C forwarding
src/pi-provider.ts  PiProvider
src/pi-judge.ts     PiJudgeProvider
tests/fake-pi.ts    pi stand-in driven by FAKE_PI_* env vars
```
