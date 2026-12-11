# @devastion/subagents

The `subagent` tool: the model runs a named **Subagent definition** as a **Subagent**, a separate run of the same Agent
binary with its own context, and gets back only its final result. Compiled into the agents that list `subagents` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`. Definitions: `src/definitions.ts`; the child's command line: `src/run.ts`; starting the process:
  `src/spawn.ts`; what the model reads back: `src/result.ts`.
- Options: `src/config.ts`, key `subagents` in `extensions.json`:

| Option           | Default | Meaning                                                                                                      |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `maxParallel`    | `4`     | Subagents running at once; the rest of a parallel call wait.                                                 |
| `timeoutSeconds` | `600`   | A Subagent that runs longer is stopped and reported as failed.                                               |
| `models`         | `{}`    | `{ "fast": "provider/model", "strong": "provider/model" }`: what the aliases in a definition's `model` mean. |

## The tool

Either `definition` and `task` (one Subagent), or `tasks`, a list of `{ definition, task }` run in parallel. A Subagent
starts with no context, so the task must say everything it needs. The result has one text item per Subagent, labelled
`[definition] task`: its final message (cut at 2000 lines or 50 KB, with a marker that gives the counts), or `ERROR: …`
with the message when it crashed, timed out or hit a model error. `details` has each run's status, model and usage
(tokens, cost) and their total. Aborting the turn stops every running Subagent. While runs go, the tool shows each one's
name, status and last activity.

## What a Subagent can do

- **Tools**: the definition's `tools` that the Agent has, minus `subagent` and `question`, passed to the child as an
  explicit `--tools` allowlist (`--no-tools` when none is left). A definition without `tools` gets every tool of the
  Agent but those two. The child keeps MCP tools when the definition has no `tools`, or when its tool set contains
  `tool_search` or an `mcp__` tool. Tools the Agent does not have drop out of the list (such as `outline` without a
  TS or Python runtime, `references` with `lsp` off, or any disabled tool).
- **Safety gate**: it is compiled into the child, so every **Rule** applies. The child has no UI, so an `ask` is a block:
  the block reason comes back in the child's result and the parent can run the step itself.
- **Model**: a definition's `model` is `fast`, `strong` or a literal `provider/model`. An alias without an entry in
  `models`, or whose model the agent does not know or has no credentials for, and a definition without `model`, use
  the session's current model. The agents ship `models` defaults from their `extensionSettings` in
  `apps/agents/agent.config.ts`.
- **Environment**: the parent's without `PI_*` variables (except the one `--agent-dir` sets), `TRACEPARENT` and
  `TRACESTATE`. When Telemetry recorded the `subagent` call, `TRACEPARENT` is set to that call's `execute_tool` span, so
  the child's spans join the parent's trace ([Telemetry](./telemetry.md)); otherwise the child has no `TRACEPARENT` and
  does not attach to the parent's own parent. `<NAME>_SUBAGENT` (the agent's name upper-cased, as in
  `%envAgentDir%`) is set to the definition's `name`, replacing any inherited value, so Telemetry can attribute the
  child's spans to it (`pi.subagent.definition`). The child runs with `--no-session --offline`, and `--approve` or
  `--no-approve` as the parent's **Project trust**.

## Definitions

Markdown files with frontmatter and the Subagent's system prompt as the body:

```markdown
---
name: scout
description: One line the model reads in the tool description.
tools: read, grep, find, ls, outline
model: fast
---

The prompt appended to the Subagent's system prompt.
```

Lookup order, lowest first: the bundled `agents/*.md` (compiled into the binary as file imports), `subagents/` in the user's
config directory, and `subagents/` in the project's config directory (`%configDir%/subagents/`), the last one only in a
trusted project. A later file with the same `name` replaces an earlier one. They are read on every call; the tool's
description (the list the model sees) is rebuilt on `session_start`, so `/reload` shows new ones.

Bundled:

- `scout` (read, grep, find, ls, outline, references; `fast`).
- `researcher` (read, tool_search, web_enable, web_search, fetch_content, get_search_content, source_check; `fast`):
  searches and fetches with the pi-web-access tools, calling `web_enable` first when `web_search` is not yet available,
  and finds MCP tools with `tool_search`.
- `reviewer` (read, grep, find, diagnostics, run_tests; `strong`): a verdict (correct or incorrect, explanation,
  confidence), then findings ordered P0 (blocking), P1 (should fix), P2–P3 (nit), each with a title, priority,
  confidence, `path:start-end` and a one-paragraph body. It reports only findings that meet oh-my-pi's six criteria
  (provable impact, actionable, unintentional, introduced by the change, no unstated assumptions, proportionate) and
  reads the receiving side of every value the change sends across a module boundary. Adapted from oh-my-pi's
  [reviewer prompt](https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/prompts/agents/reviewer.md)
  (MIT, `agents/reviewer.LICENSE`). The reply is text; nothing parses or validates the fields.
- `committer` (bash, read; `fast`): one local commit by the commit skill, or a question back when the selection is
  unclear. Its description tells the parent to call it only after the user approved that commit, since it cannot ask.
- `planner` (read, grep, find, ls, outline, references; `strong`): numbered steps, each naming its files and the check that proves
  it done, plus risks and open decisions.
- `diagnoser` (read, grep, find, ls, bash, outline, references, diagnostics, run_tests; `strong`): reproduces a failure and returns
  its root cause and a suggested fix; its prompt forbids edits through bash.
- `implementer` (read, grep, find, ls, edit, write, bash, outline, references, diagnostics, run_tests; `strong`): one
  scoped change from its brief, checked, with no tests unless the brief names them.
- `tester` (the implementer's tools; `strong`): exactly the tests its task names, changing only test files.
- `verifier` (read, grep, find, ls, bash, outline, references, diagnostics, run_tests; `strong`): checks each acceptance criterion
  through the real public entry point and returns pass, fail or blocked with the commands run; its prompt forbids edits
  through bash.
- `security-auditor` (read, grep, find, ls, outline, references; `strong`): security findings from static evidence, ranked by
  severity, each with preconditions, impact and a mitigation; confirmed findings apart from hypotheses.
- `docs-verifier` (read, grep, find, ls, outline, references; `fast`): checks documented commands, flags, config keys, defaults and
  API examples against the source and returns each mismatch with a correction.
- `performance-investigator` (read, grep, find, ls, bash, outline, references; `strong`): compares a baseline and a candidate on one
  workload by the `benchmark-comparison` skill, within a time budget the task must name.

<!--@include: ../.vitepress/options/subagents.md-->
