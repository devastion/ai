---
name: harnessing-pi
description: Build, change or debug the pi coding agent harness itself — extensions (tools, commands, event hooks, guards, UI, state, MCP registration), skills, subagents (`agents/*.md`), prompt templates, AGENTS.md / SYSTEM.md and pi packages. Use when asked to add or fix a pi tool, hook, slash command, widget, subagent or its frontmatter, skill, template or package, or when a pi extension misbehaves.
metadata:
  pi-version: "1.7.0"
  package: "@earendil-works/pi-coding-agent"
---

# Harnessing pi

Facts in this skill were checked against `@earendil-works/pi-coding-agent@1.7.0` (Node ≥ 22.19). If `pi --version` differs, check the installed `docs/` and `CHANGELOG.md` before relying on a signature.

## 1. Pick what to build

| Need | Build | Read | Copy |
|---|---|---|---|
| Code that runs every time: tools, hooks, guards, UI, state | Extension | [references/extension.md](references/extension.md) | `templates/extension/` |
| Knowledge the model loads only when relevant | Skill | [references/skill.md](references/skill.md) | `templates/skill.md` |
| Delegated role the model spawns with `Agent` | Subagent | [references/subagent.md](references/subagent.md) | `templates/subagent.md` |
| Workflow the user starts with `/name` | Prompt template | [references/prompt.md](references/prompt.md) | `templates/prompt.md` |
| Rules for every turn, or a system prompt change | `AGENTS.md` / `APPEND_SYSTEM.md` | [references/prompt.md](references/prompt.md) | — |
| External service with an MCP server | `mcp.json` entry or `pi.registerMcpServer()` | [references/extension.md](references/extension.md) | — |
| Bundle to version, share or install elsewhere | Pi package | [references/package.md](references/package.md) | `templates/package/` |

Choose the lightest option that works. Do not write an extension when a skill, template or MCP entry is enough.

## 2. Template tokens

Replace every token after copying. Delete the `## References` section of a skill template if the skill has no `references/` files; the placeholder link `references/details.md` does not exist. When you finish, `grep -rn "__[A-Z_]*__"` over the copied files must return nothing.

| Token | Meaning | Format |
|---|---|---|
| `__NAME__` | Extension, skill, prompt or package name; also the command name | kebab-case |
| `__TOOL_NAME__` | Tool name the model calls | snake_case |
| `__DESCRIPTION__` | One sentence on what it does | plain text |
| `__TITLE__` | Skill heading | Title Case |
| `__TRIGGER__`, `__SITUATION_*__`, `__STEP_*__`, `__CONSTRAINT__`, `__CONDITION__`, `__HOW_TO_CHECK_THE_RESULT__` | Skill body content | instructions |
| `__INSTRUCTION__`, `__OUTPUT_SHAPE__` | Prompt and subagent body content | instructions |
| `__MODEL__` | Subagent model | `provider/modelId` or fuzzy name |
| `__NOT_FOR__`, `__ROLE__`, `__INPUTS__` | Subagent routing and body content | plain text |

## 3. Naming

Pi enforces names only for skills. Elsewhere the file or registered name becomes the identifier, so the rest is convention.

Pi rules:
- **Skill `name`:** 1–64 characters of lowercase letters, digits and hyphens; no leading, trailing or double hyphens; match the directory name. On a duplicate, the first one found wins and pi warns.
- **Prompt template:** the file name is the command (`review.md` → `/review`).
- **Tool name:** letters, digits, `_` and `-`, up to 64 characters (provider limit). Registering `read`, `bash`, `edit`, `write`, `grep`, `find`, `ls` or `powershell` replaces the built-in.
- **Command name:** a duplicate across extensions becomes `/name:1`, `/name:2`. An extension command hides a prompt template of the same name.

| Kind | Style | Examples |
|---|---|---|
| Skill | kebab-case, gerund + object | `harnessing-pi`, `reviewing-code` |
| Subagent (`agents/*.md`) | kebab-case role noun; same as file name and frontmatter `name` | `scout`, `security-reviewer` |
| Prompt template | kebab-case imperative verb, short | `review`, `fix-ci` |
| Extension (folder, package) | kebab-case noun for what it adds | `guard`, `plan-mode` |
| Tool | snake_case verb_noun | `ask_user`, `web_fetch` |
| Command | kebab-case; same as the extension if it has one main command | `/plan`, `/undo` |
| Flag | kebab-case | `--plan`, `--no-guard` |
| Status, widget, message, entry ids | `<extension>:<id>` (one shared namespace) | `guard:status`, `todo:list` |
| Package | kebab-case; scoped if published | `@you/pi-harness` |

Avoid generic names (`helper`, `utils`), version numbers in names (use `metadata` or `package.json`), and renaming a tool or entry type after sessions exist: old sessions rebuild state by matching the name.

## 4. Workflows

### Extension
1. Copy `templates/extension/` to `~/.pi/agent/extensions/<name>/` (global) or `.pi/extensions/<name>/` (project, loads after trust). Pi loads `<name>/index.ts`, which re-exports `src/index.ts`.
2. Replace the tokens, then look up every event and API you use in `references/extension.md`. Adapt a recipe from there if one fits.
3. Implement in `src/`. Export the pure logic so it can be tested.
4. Run `pnpm install`, `pnpm run typecheck` and `pnpm test`. Update `tests/` to cover what you built.
5. Run `/reload` in pi, check the startup diagnostics, and trigger the behaviour once.

### Skill
1. Copy `templates/skill.md` to `<skills dir>/<name>/SKILL.md`. Replace the tokens and delete the guidance comment.
2. Follow the writing rules in `references/skill.md`. Move bulk material into `references/` and mechanical steps into `scripts/`.
3. Run `/reload`, confirm `/skill:<name>` appears, and test that a matching prompt makes the model read it.

### Subagent
1. Copy `templates/subagent.md` to `.pi/agents/<name>.md` (project) or `~/.pi/agent/agents/<name>.md` (global). Replace the tokens and delete the guidance comment.
2. Keep only the frontmatter fields you need. Look each one up in `references/subagent.md`; fields are `snake_case`.
3. Give the least tools that work and say in the body what the task message supplies and what to return.
4. Run `/reload`, check `/agents`, then spawn it once with `Agent`.

### Prompt template
1. Copy `templates/prompt.md` to `<prompts dir>/<name>.md`. Replace the tokens and delete the guidance comment.
2. Use `$1`, `$@` and `${1:-default}` (never `{{name}}`). Wrap user input in tags.
3. Run `/reload`, then run `/<name>` with and without its optional arguments.

### Package
1. Copy `templates/package/`. Replace the tokens, then replace or delete the examples.
2. Add resources under `extensions/`, `skills/` and `prompts/`, following the workflows above.
3. Run `pi install ./<dir>`, then check `pi list`, `pi config` and `/reload`.

## 5. Hard rules (extensions)

- Import types and helpers from `@earendil-works/pi-coding-agent`, `Type` from `typebox`, `StringEnum` from `@earendil-works/pi-ai`. Use `import type` for type-only imports. Import local files with the `.ts` extension.
- Write erasable TypeScript only: no `enum`, `namespace` or constructor parameter properties.
- Tool arguments are validated as JSON Schema. `Type.Refine()` and other TypeBox-only checks are not run, so check those constraints in `execute`.
- Report a tool failure by throwing or by returning `isError: true`. Keep the type of `details` the same in every result.
- Start no processes, timers or watchers in the factory. Start them in `session_start`; clean up in `session_shutdown`.
- Guard dialogs with `ctx.hasUI`; `ctx.ui.custom()` also needs `ctx.mode === "tui"`. With no UI, choose a safe default (for a guard, block).
- Cap tool output with `truncateHead` / `truncateTail` (50KB / 2000 lines) and say where the full output is saved.
- Wrap read-modify-write file changes in `withFileMutationQueue(absolutePath, fn)`.
- Keep branch-following state in tool `details`. Rebuild it from `ctx.sessionManager.getBranch()` on both `session_start` and `session_tree`.
- Pass `ctx.signal` to nested async work.
- Each `promptGuidelines` entry must name its tool.
- `agent_settled` means done. `agent_end` is not final.
- Session control (`newSession`, `fork`, `switchSession`, `reload`, …) exists only in command handlers. `return` right after `await ctx.reload()`. Don't keep `pi` or `ctx` across session replacement.
- Copy component render output (`readonly string[]`) before editing it.
- In packages, host packages go in `peerDependencies` as `"*"`.

## 6. Done means

- The resource loads on `/reload` with no startup diagnostics.
- For extensions: `pnpm run typecheck` and `pnpm test` pass, and the no-UI path is tested.
- The behaviour was triggered and observed in a real session. Report what you verified and what you did not.
- No `__TOKEN__`, `TODO` or template guidance comment is left.
