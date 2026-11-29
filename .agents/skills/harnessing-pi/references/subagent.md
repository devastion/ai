# Subagents (`@tintinweb/pi-subagents`)

Covers custom agent files (`agents/<name>.md`). Start from `templates/subagent.md`. Facts come from the upstream README of [tintinweb/pi-subagents](https://github.com/tintinweb/pi-subagents) (checked 2026-07, v0.26.x). Pi itself has no subagents: the extension provides the `Agent`, `SubagentWorkflow`, `get_subagent_result` and `steer_subagent` tools and the `/agents` command. Check the installed version's README if a field misbehaves.

## Locations

Higher priority wins on the same `name`. Defaults are overridden by any file with the same name.

| Priority | Location | Scope |
|---|---|---|
| 1 | `.pi/agents/<name>.md` | Project; `/agents` writes here |
| 2 | `.agents/agents/<name>.md` | Project, shared `.agents` workspace |
| 3 | `$PI_CODING_AGENT_DIR/agents/<name>.md` (default `~/.pi/agent/agents/`) | Global |
| 4 | Paths in a package's `package.json` → `pi.subagents.agents` | Package (read-only in `/agents`) |

- A package must declare `"pi": { "subagents": { "agents": ["./agents"], "workflows": ["./workflows"] } }`. There is no convention-directory fallback.
- An unparseable file is skipped with a warning. `strictAgentFiles: true` in `subagents.json` fails startup instead.
- Built-in types: `general-purpose`, `Explore`, `Plan`. Type names resolve case-insensitively. `disableDefaultAgents` removes them.

## File format

YAML frontmatter plus a Markdown body. The body is the system prompt. Every field is optional.

```markdown
---
name: auditor
description: Use when … Not for …
tools: read, grep, find
---
You are an auditor. …
```

## Frontmatter fields (all of them)

### Identity

| Field | Default | Meaning |
|---|---|---|
| `name` | file name | The agent type: what `subagent_type` and `@handle` address. A `:` is rejected (reserved). Two files with one name: the later load wins. |
| `description` | file name | Shown in the `Agent` tool listing; the orchestrator routes on it. Write "Use when …" and name what it is not for. |
| `display_name` | the type | UI label only. |
| `color` | none | Badge color: `red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan`; quoted hex `"#8B5CF6"`; or aliases (`amber`, `teal`, `indigo`, `gold`, `neon-green`, `neon-cyan`, `metallic-blue`, `violet`, `rose`, `lime`, `gray`/`grey`, `fuchsia`, `slate`, `navy`). An invalid value shows no badge. |
| `enabled` | `true` | `false` hides the agent (also an override stub for a default or package agent). |

### Model

| Field | Default | Meaning |
|---|---|---|
| `model` | parent model | `provider/modelId` or a fuzzy name (`haiku`). `.`/`-` and a trailing date stamp are interchangeable. If nothing resolves, the agent silently inherits the parent model; `/agents` flags it `(unavailable, fallback: inherit)`. |
| `thinking` | inherit | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. Pi clamps unsupported levels. |
| `max_turns` | unlimited | Soft limit, then a steer message, then `graceTurns`, then abort. `0` or omitted = unlimited. |
| `cache_retention` | `cacheRetention` setting (`inherit`) | `short`, `long` or `none`. |

### Tools, extensions, skills

| Field | Default | Meaning |
|---|---|---|
| `tools` | all 7 built-ins | Comma list or array. Built-in names (`read, bash, edit, write, grep, find, ls`; Claude Code names `Read`, `Glob` also work), `*`/`all`, `none`, `ext:<extension>` or `ext:<extension>/<tool>`, bare `mcp__<server>__<tool>` (`*` patterns allowed). Typos raise a `tools-error:` warning. An agent whose tools resolve to nothing is refused. |
| `disallowed_tools` | none | Denied even if an extension provides them. Also decides whether `memory` is read-only. |
| `extensions` | `true` | `true` all, `false` none, or a list (`[mcp]`, `[builtin:mcp, builtin:codemode]`, `["*", "/abs/x.ts"]`). The only authority for loading; `ext:` in `tools` only narrows. |
| `exclude_extensions` | none | Denylist applied after `extensions`; exclude wins. Plain names only. Not a sandbox: factory code still runs. |
| `skills` | `true` | `true` inherit parent's, `false` none, comma list preloads only those into the system prompt. |
| `isolated` | `false` | Hermetic mode: forces `extensions: false`, `skills: false`, drops `ext:`. Built-in tools only. Not the same as `isolation`. |
| `allowed_subagents` | none | Enables nested `Agent` tools. A list of types, `all` (`"*"`, `true`), or none. A privilege boundary: the parent gains the union of what listed children can do. Capped by `maxSubagentDepth`. |

Any `ext:` entry turns extension tools into an explicit allowlist. With `extensions: true`, every subagent starts its own `mcp.json` servers. Add `exclude_extensions: builtin:mcp` to opt out, and address built-ins by their full `builtin:` name.

### Prompt and context

| Field | Default | Meaning |
|---|---|---|
| `prompt_mode` | `replace` | `replace`: body is the whole system prompt, no AGENTS.md inheritance. `append`: body is added to the parent's prompt. |
| `inherit_context` | `false` | Forks the parent conversation into the agent. |

### Execution and state

| Field | Default | Meaning |
|---|---|---|
| `run_in_background` | follows `backgroundByDefault` | `true` detached, `false` blocking. |
| `isolation` | none | `worktree` runs in a git worktree and commits to a branch. `off` (also `none`, `no`, `false`) refuses one even if the caller asks. Disabled globally by `worktreeIsolation: false`. |
| `memory` | none | `project` (`.pi/agent-memory/<name>/`), `local` (`.pi/agent-memory-local/<name>/`) or `user` (`<agentDir>/agent-memory/<name>/`). Read-only agents get read-only memory. |
| `persist_session` | `rememberAgents` (`true`) | Persist as a pi session so `@handle` and `resume` can reopen it. |
| `session_dir` | pi default | Session directory when persisting; relative to the agent cwd. A directory outside the parent's lists the session as a root in `/resume`. |
| `output_transcript` | `outputTranscript` (`true`) | Write the `.output` transcript. Independent of `persist_session`, `isolation` and `memory`. |

### Frontmatter is authoritative

If a file sets `model`, `thinking`, `max_turns`, `inherit_context`, `run_in_background`, `isolated` or `isolation`, the value is locked. `Agent` tool parameters only fill fields the file leaves unset. Exceptions: workflow `agent()` options decide `isolation`; workflow children and scheduled runs never inherit context.

### Spelling

Fields are `snake_case`. Claude Code's `disallowedTools` is read as `disallowed_tools`. Do not use camelCase for the others.

## Project settings (`subagents.json`)

Settings live in `~/.pi/agent/subagents.json` (global) and `.pi/subagents.json` (project, wins). In this repo `agent/subagents.ts` generates it, typed by `agent/types/subagents.ts` (generated; do not edit). Settings that decide what an unset field means: `backgroundByDefault`, `rememberAgents`, `cacheRetention`, `outputTranscript`, `worktreeIsolation`, `maxSubagentDepth`, `defaultMaxTurns`, `graceTurns`, `fallbackSubagent`, `disableDefaultAgents`, `strictAgentFiles`.

## Writing rules

- Write `description` as a routing rule: "Use when …", the boundary ("Not for …") and a pointer to the sibling agent for the excluded case.
- Give the least tools that do the job. A read-only agent gets no `write`, `edit` or `bash`.
- Prefer `prompt_mode: replace` plus `skills:` over a long body. Preloaded skills cost context in every run.
- Subagents do not see the conversation unless `inherit_context: true`. The body must say what the task message supplies.
- Say what the agent returns. The parent reads only the final text.
- Pin `model` and `max_turns` for cheap or bounded agents (for example a scout on a small model).
- Set `allowed_subagents` only on an agent that owns a real fan-out job.

## Verify

1. Run `/reload`, then `/agents` and check the agent is listed with its tools, model and no `(unavailable, fallback: inherit)` flag.
2. Spawn it: `Agent({ subagent_type: "<name>", prompt: "…", description: "…" })`.
3. Read startup warnings for `tools-error:`, `extension-error:` and skipped files.
4. Check the result against the locked fields (model, turns) in the run header.
