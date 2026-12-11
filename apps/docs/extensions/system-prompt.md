# @devastion/system-prompt

**System prompt rules**: edits the `<rules>` section of the agent's system prompt, dropping rules that conflict with the
active tools or the user's own instructions and appending rules of its own. Compiled into the agents that list
`system-prompt` in `apps/agents/agent.config.ts` (Pi 1.9.1).

- Entry: `src/index.ts` (the `before_agent_start` hook). Rule editing: `src/rules.ts`.
- Options: `src/config.ts`, key `system-prompt` in `extensions.json`.
- Files: none.

## What it changes

On every `before_agent_start` it rebuilds `systemPromptOptions.sections.rules` from the rendered `<rules>` section, in
place. It never returns `systemPrompt` or sets `forceSystemPrompt`, so Pi patches only that section and the cached
prompt prefix survives. Rebuilding from the rendered text keeps whatever rules Pi and the active tools contribute.

- A rule in `dropRules` is removed, always or only while one of its `whenTools` is active.
- Rules in `addRules` are appended; duplicates are removed and order is kept.

When the prompt has no `<rules>` section (a `SYSTEM.md` or `--system-prompt` replaced the default), it changes nothing.

## Why these defaults

- Pi adds that exact bash rule when `bash` is selected, `powershell` is not, and no tool is named `grep`, `find` or `ls`
  (with `powershell` too, Pi words it differently and the entry does not match). Search tools with other names (pi-fff's
  `ffgrep` and `fffind`, in its non-default modes) then contradict it, so it is dropped only while they are active. In
  pi-fff's default `override` mode its tools are named `grep` and `find`, so Pi does not add the rule at all.
- Conciseness is left to the user's own instructions.
- Pi places the user's `APPEND_SYSTEM.md` (the addendum) before the project's `AGENTS.md`; the added rule settles
  conflicts between them in the project's favour.

## On a Pi upgrade

`dropRules` match Pi's rule text exactly. When the sync-upstream skill moves to a newer Pi, compare the rules in
`dist/core/system-prompt.js` (`buildRules`) with the defaults.

<!--@include: ../.vitepress/options/system-prompt.md-->
