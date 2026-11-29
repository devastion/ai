# preset

Switches the harness to another model provider with one command: `/preset anthropic`, `/preset openai`, `/preset antigravity`.

A preset sets the main model and thinking level and maps three tiers (`strong`, `mid`, `cheap`) to concrete models. Subagents get their model from the tier of their agent file.

## Commands

| Command | Behaviour |
| --- | --- |
| `/preset` | Selector with description, main model and status |
| `/preset <name> [--session]` | Apply; `--session` leaves the default for new sessions alone |
| `/preset status` | Active preset, main model, tiers with auth state |
| `/preset list` | The presets as text |

Flag `--preset <name>`. A `--model` or `--provider` on the command line wins over the preset's main model. Shortcut `ctrl+shift+u` cycles the presets (`shortcut` in `preset.json`).

## Files

| File | Content |
| --- | --- |
| `<agent dir>/presets.json` | Preset definitions, generated from `agent/presets.ts` by `pnpm run transpile` |
| `<cwd>/.pi/presets.json` | Project presets, trusted projects only; a preset of the same name replaces the global one whole |
| `<agent dir>/preset-state.json` | The default for new sessions, `{ "name": "<preset>" }` |
| `<agent dir>/preset.json` | `shortcut` and `agentTierAliases` |

Startup order: `--preset`, then the latest `preset:state` entry of the branch (resume, `/tree`), then `preset-state.json`.

## Subagents

`opensec-pi-subagents` has no runtime model override, and an agent file's `model:` always beats a model passed per call. So:

- Agent files carry `tier: strong | mid | cheap` and no `model:`.
- `subagents.json` sets `allowModelOverride: true`, which makes the `Agent` tool accept `model` and `thinking`.
- On every `Agent` tool call the extension reads the agent file's tier and fills `model` (and the tier's `thinking`), unless the caller set one or the call resumes an agent.

Limits: `@mentions`, scheduled jobs, RPC spawns (`handoff`) and workflow `agent()` calls ignore a per-call model, so those subagents run on the main model. Without an active preset, subagents also run on the main model. A tier that is unavailable changes nothing. The agent file's own `thinking:` wins over the tier's.

## Events

- `preset/changed/v1` is published on every apply; `preset/request/v1` makes it publish again.
- `metrics/event/v1` `{ ext: "preset", name: "apply" }`.
