# Project system prompt

`.pi/extensions/system-prompt/` is a **Project extension**: the Pi you develop this repo with (stock Pi or Pi-Bolt) loads
it. It is not compiled into any agent and is not in the plugins package or `agent.config.ts`. Pi loads it from
`.pi/extensions/` once the project is trusted; `/reload` picks up changes.

## What it changes

On every `before_agent_start` it edits `systemPromptOptions` in place and never returns `systemPrompt` or sets
`forceSystemPrompt`, so Pi patches only the changed sections and the cached prompt prefix survives.

- **`rules`**: rebuilt from the rendered `<rules>` section. Configured rules are dropped, either always or
  only while one of their `whenTools` is active, and configured rules are appended. Rebuilding from the rendered text
  keeps whatever rules the running Pi and its tools contribute.
- **`repo_pi`**: a new section. The `<docs>` section points at the documentation of the running Pi, but code in
  this repo targets the pinned, patched Pi in `node_modules/@earendil-works/pi-coding-agent` (see
  [Fork patches](./fork-patches.md)). The section names that copy and its version, read from its `package.json`, or
  asks for `scripts/setup.sh` when it is missing.

When the prompt has no `<rules>` section (a `SYSTEM.md` or `--system-prompt` replaced the default), `rules` is left
alone.

## Options

`.pi/extensions/system-prompt/config.json`, optional. Each key it sets replaces that default; an invalid file is
reported once and ignored.

| Key         | Default                                                                                                                         | Meaning                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `repoPi`    | `true`                                                                                                                          | Add the `repo_pi` section.                                                     |
| `dropRules` | `"Be concise in your responses"` always; `"Use bash for file operations like ls, rg, find"` when `ffgrep` or `fffind` is active | Rules removed from `rules`: `{ "rule": "<exact text>", "whenTools"?: [...] }`. |
| `addRules`  | `"When project instructions conflict with the addendum, follow the project instructions"`                                       | Rules appended to `rules`.                                                     |

The defaults live in `prompt.ts` (`DEFAULT_CONFIG`).

## Why these defaults

- The bash rule comes from Pi when no tool is named `grep`, `find` or `ls`. Search tools with other names (the fff
  extension's `ffgrep` and `fffind`) then contradict it, so it is dropped only while they are active.
- Conciseness is left to the user's own instructions.
- Pi places the user's `APPEND_SYSTEM.md` (the addendum) before the project's `AGENTS.md`; the added rule settles
  conflicts between them, such as comment style, in the project's favour.

## On a Pi upgrade

`dropRules` match Pi's rule text exactly. When the sync-upstream skill moves to a newer Pi, compare the rules in
`dist/core/system-prompt.js` (`buildRules`) with the defaults. The tests in `.pi/extensions/system-prompt/tests/`
run with `vp test`.
