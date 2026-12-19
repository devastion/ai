# Configuration

The files in `apps/pi/` that set Pi's behavior. Each one is exported by the build
(see [Agent directory](./index.md)) and linked into `~/.config/pi/agent`.

## Settings (`config/settings.ts`)

`config/settings.ts` is serialized to `settings.json`.

| Key                               | Value                      | Meaning                                                          |
| --------------------------------- | -------------------------- | ---------------------------------------------------------------- |
| `defaultProvider`                 | `router`                   | The virtual provider that routes between models.                 |
| `defaultModel`                    | `auto`                     | `router/auto`: plan with one model, then implement with another. |
| `enabledModels`                   | list                       | Models shown in the model picker (see below).                    |
| `modelThinkingLevels`             | derived                    | Thinking level per model, taken from `config/models.ts`.         |
| `theme`                           | `system`                   | Follows the OS appearance.                                       |
| `quietStartup`                    | `header`                   | Shows only the header at startup.                                |
| `showHardwareCursor`              | `true`                     | Keeps the terminal cursor visible.                               |
| `extensions`, `prompts`, `skills` | `extensions/*` and similar | Where Pi looks, relative to the agent directory.                 |
| `warnings.anthropicExtraUsage`    | `false`                    | Silences the extra-usage warning.                                |
| `npmCommand`                      | `pnpm --ignore-scripts`    | Package manager Pi uses for installs.                            |

Enabled models: `router/auto`, `router/review`, `claude-haiku-5-5`,
`claude-sonnet-5-5`, `claude-opus-5-5`, `gpt-6.3-astra`, `gpt-6.2-sol`,
`gpt-6.1-terra` and `gpt-6-luna`.

## Models and the router (`config/models.ts`)

`config/models.ts` lists each model with a reasoning level and a context budget.

| Provider  | Model               | Reasoning | Window |
| --------- | ------------------- | --------- | ------ |
| openai    | `gpt-6.3-astra`     | high      | 400k   |
| openai    | `gpt-6.2-sol`       | high      | 400k   |
| openai    | `gpt-6.1-terra`     | medium    | 300k   |
| openai    | `gpt-6-luna`        | low       | 200k   |
| anthropic | `claude-fable-5-2`  | high      | 400k   |
| anthropic | `claude-opus-5-5`   | high      | 400k   |
| anthropic | `claude-sonnet-5-5` | medium    | 300k   |
| anthropic | `claude-haiku-5-5`  | low       | 200k   |

Each window is a token count derived from the reasoning level. A tenth of it is
reserved (`reserve`) for the response. `claude-fable-5-2` is defined but not in
`enabledModels`, so it does not appear in the picker.

### Router targets

`routerTargets` sets the physical models used by each router and provider. `/router openai` or `/router anthropic` changes the persisted default for new sessions; the active session remains pinned.

| Provider    | Auto planning     | Review planning     | Implementation     |
| ----------- | ----------------- | ------------------- | ------------------ |
| `openai`    | `gpt-6.3-astra`   | `gpt-6.2-sol`       | `gpt-6-luna`       |
| `anthropic` | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` |

- `router/auto` classifies each new user request locally. Simple requests go
  directly to the implementation model; complex tasks start with planning and
  switch to implementation after the first successful `edit` or `write`. Short
  follow-ups such as "also" or "continue" stay in the current phase. Use
  `/router reset` to return to planning.
- `router/review` starts in read-only planning. Only built-in `read`, `grep`,
  `find`, and `ls` tools are available until you choose Implement in `/feature`; all other
  tools, including shell and subagents, are blocked. The phase follows the
  session branch. Running `/feature` returns to read-only mode.
- `/router status` shows the provider, phase, thinking override and recorded
  usage. `/router thinking LEVEL` sets a session-scoped override; `auto` returns
  to phase defaults. Errors retry on the same provider, with one stronger-model
  escalation when the provider reports a failed response.

## Keybindings (`config/keybindings.ts`)

`config/keybindings.ts` is serialized to `keybindings.json`.

- `tui.select.*`: list navigation with `j`/`k`, `ctrl+n`/`ctrl+p` and
  `ctrl+d`/`ctrl+u` paging.
- `tui.altScreen.*`: `alt+j`/`alt+k` and `ctrl+home`/`ctrl+end` in full-screen views.

`app.model.select` and `app.tree.filter.labeledOnly` are unbound by default.

Extension shortcuts (for example `alt+p`, `alt+s`, `alt+shift+c`) are set by the
extensions themselves. See [Extensions](./extensions.md#shortcuts).

## MCP

`config/mcp.ts` defines two MCP servers:

- `context7`: a hosted HTTP server. Its request sends an `Authorization` header
  whose value is a secret placeholder. Do not put a real key in this file.
- `markitdown`: a local server started with `uvx markitdown-mcp`.

Nothing in this repository imports `config/mcp.ts`. The build does not write an MCP
config from it. The configured path for a live `mcp-adapter.json` is only
guarded by the build, not generated. How Pi's adapter reads these definitions is
not verified here.

## Instructions (`instructions/`)

| File               | Role                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `AGENTS.md`        | Global context: environment, ownership of Pi config, delegation rules, Git and code style. |
| `APPEND_SYSTEM.md` | Appended to the system prompt: safeguards, evidence, scope, decisions and reporting.       |

They live under `instructions/` so that this repository's own `AGENTS.md` is not
loaded as project context when Pi runs inside the checkout.

A trusted project's `.pi/APPEND_SYSTEM.md` replaces the global append prompt.
Keep critical rules in runtime controls, such as the
[permissions and sandbox](./extensions.md#safety) extensions.

## Environment variables

| Variable              | Read by                       | Effect                                                                                            |
| --------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `PI_CODING_AGENT_DIR` | Build, link and screenshots   | Pi agent directory. The linker defaults to `~/.config/pi/agent` when unset.                       |
| `PI_TELEMETRY`        | `packages/telemetry/sdk.ts`   | `0` turns telemetry off.                                                                          |
| `PI_TELEMETRY_STORE`  | `packages/telemetry/store.ts` | `0` stops writing to the local telemetry store. Set on subagent children.                         |
| `PI_LENS_CONFIG_PATH` | `apps/pi/scripts/build.ts`    | Path of the pi-lens config, guarded by the build.                                                 |
| `PI_GLYPHS`           | `apps/pi/lib/ui/tokens.ts`    | Glyph set of the TUI: `nerd` (default), `unicode` or `ascii`. See [lib/ui](./lib.md#conventions). |
