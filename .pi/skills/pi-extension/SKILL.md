---
name: pi-extension
description: Builds, changes and debugs pi extensions — tools, slash commands, event hooks, guards, UI widgets, branch-aware state, MCP server registration and extension tests. Use when asked to add or fix a pi tool, hook, guard, command, shortcut, flag, widget or status line, or when an extension misbehaves or fails to load. To choose between extension, skill, subagent or prompt template, use pi-code-style. For compiling extensions into the binary, use pi-bolt.
metadata:
  pi-version: "1.7.0"
  package: "@earendil-works/pi-coding-agent"
---

# Pi extension

Facts here were checked against `@earendil-works/pi-coding-agent@1.7.0` (Node ≥ 22.19). If `pi --version` differs, check the installed `docs/` and `CHANGELOG.md` before relying on a signature.

Do not write an extension when a skill, prompt template or MCP entry is enough: see `pi-code-style`. Names (tool, command, event, flag, status ids) follow `pi-code-style` `references/naming.md`.

## Workflow

1. Copy the files for the target described below. Pi loads `<name>/index.ts`, which re-exports `src/index.ts`.
2. Replace the tokens (below), then look up every event and API you use in [references/extension.md](references/extension.md). Adapt a recipe from there if one fits.
3. Implement in `src/`. Export the pure logic so it can be tested.
4. Run the typecheck and the tests. Cover what you built, including the no-UI path.
5. Run `/reload` in pi, check the startup diagnostics, and trigger the behaviour once.

Read `references/extension.md` for the entry point, the event list, `registerTool`, `registerCommand`, `ctx`, hot reload and the recipes (guard, diagnostics, todo state, plan mode, compaction, per-turn context, notify, reload, MCP).

## In this repo (`@devastion/ai`)

- Copy `index.ts`, `src/` and `tests/` from `templates/extension/` to `agent/extensions/<name>/` and add a `README.md`. Skip the template's `package.json` and `tsconfig.json`: the root ones apply, and Pi is a peer dependency of the workspace.
- Build `tests/fake-pi.ts` on `createFakePiCore` from `@devastion/pi-lib/testing`. Share code through `@devastion/pi-lib`, not relative paths.
- When extensions communicate, follow [the inter-extension event guide](references/extension.md#inter-extension-events) for contracts, helper reuse and compatibility tests.
- Test with vitest (`describe` and `it`, booleans asserted with `toStrictEqual`).
- Follow the root `AGENTS.md` verification instructions. `oxlint` is the authority on style.
- To ship the extension compiled into the pi-bolt binary, follow the `pi-bolt` skill.

## Standalone targets

Use `index.ts` and `src/` as a starting point for an extension outside this workspace, such as a trusted project's `.pi/extensions/<name>/`. Use the template manifests when the standalone package needs them. Replace `@devastion/pi-lib` imports with local equivalents and write test doubles for that package instead of copying `tests/`, which depends on the private workspace library. Do not copy anything into a user's active configuration without approval.

## Template tokens

| Token | Meaning | Format |
| --- | --- | --- |
| `__NAME__` | Extension name and main command | kebab-case |
| `__TOOL_NAME__` | Tool the model calls | snake_case |
| `__DESCRIPTION__` | One sentence on what it does | plain text |

When you finish, `grep -rn "__[A-Z_]*__"` over the copied files must return nothing.

## Hard rules

- Import types and helpers from `@earendil-works/pi-coding-agent`, `Type` from `typebox`, `StringEnum` from `@earendil-works/pi-ai`. Use `import type` for type-only imports. Import local files with the `.ts` extension.
- Write erasable TypeScript only: no `enum`, `namespace` or constructor parameter properties.
- Tool arguments are validated as JSON Schema. `Type.Refine()` and other TypeBox-only checks do not run: check those constraints in `execute`.
- Report a tool failure by throwing or by returning `isError: true`. Keep the type of `details` the same in every result.
- Start no processes, timers or watchers in the factory. Start them in `session_start`, clean up in `session_shutdown`. Compiled-in extensions keep module state across `/reload`: keep state in the factory.
- Guard dialogs with `ctx.hasUI`. `ctx.ui.custom()` also needs `ctx.mode === "tui"`. With no UI, choose a safe default (for a guard, block).
- Cap tool output with `truncateHead` or `truncateTail` (50 KB / 2000 lines) and say where the full output is saved.
- Wrap read-modify-write file changes in `withFileMutationQueue(absolutePath, fn)`.
- Keep branch-following state in tool `details`. Rebuild it from `ctx.sessionManager.getBranch()` on both `session_start` and `session_tree`.
- Pass `ctx.signal` to nested async work.
- Each `promptGuidelines` entry names its tool.
- `agent_settled` means done. `agent_end` is not final.
- Session control (`newSession`, `fork`, `switchSession`, `reload`, …) exists only in command handlers. `return` right after `await ctx.reload()`. Do not keep `pi` or `ctx` across a session replacement.
- Copy component render output (`readonly string[]`) before editing it.
- Import only types from `@earendil-works/pi-coding-agent` where possible: a value import evaluates pi's whole API at startup.

## Done means

- The extension loads on `/reload` with no startup diagnostics.
- Typecheck and tests pass, and the no-UI path is tested.
- You triggered the behaviour in a real session. Report what you verified and what you did not.
- No `__TOKEN__`, `TODO` or template guidance comment is left.
