# Extension API

Upstream docs (read them; do not write from memory):

- `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`: factories, `pi.registerCommand`, events, `ctx` (`ctx.hasUI`, modes).
- `node_modules/@earendil-works/pi-coding-agent/examples/extensions/`: working examples, such as `commands.ts`.

Pi's types, the source of truth for event fields:

- Events and `ctx`: `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`.
- Messages, `Usage`, `StopReason`: `pi-ai/dist/types.d.ts` beside the resolved package, i.e.
  `$(readlink -f node_modules/@earendil-works/pi-coding-agent)/../pi-ai/dist/types.d.ts`.
- `rg` skips `node_modules` (gitignored): search it with `rg -uu` or `grep -r`, excluding `dist/bundle/` (minified
  chunks, one line each); `dist/core/` and `dist/modes/` are readable.

Pitfalls found in this repo:

- Print mode (`--print`) has no UI: `ctx.ui.notify` does nothing. Write to `process.stdout` when `!ctx.hasUI`
  (`/plan` in `packages/plan-mode/src/index.ts`).
- Print and RPC mode exit without a model. For credential-free checks, `scripts/verify-bin.ts` sets a dummy
  `ANTHROPIC_API_KEY`; commands run before any request.
- Never list `@earendil-works/pi-*` or `typebox` in `dependencies`: Pi provides them, and a copy would be a second Pi.
  `@devastion/config` is a workspace dependency (`workspace:*`) with no peer dependencies on purpose (a peer makes
  pnpm copy it instead of linking it, which breaks `pnpm deploy` and Node's type stripping).
- Ask the user and show state only through the UI kit, `@devastion/ui` (`apps/docs/development/ui.md`): its dialogs
  instead of `ctx.ui.select`/`confirm`/`input`/`editor`/`custom`, its display helpers for status and widget text. It
  is a `workspace:*` dependency with exact `@earendil-works/pi-coding-agent` and `pi-tui` peers (no `typebox`); its dialogs announce the User wait.
- To show the session's Agent state outside the terminal (a status line, a menu bar), use `watchAgentState` from
  `@devastion/ui/agent-state` rather than listening to Pi's events yourself, so every host shows the same state.
- Options: `references/extension-config.md` (`defineExtensionConfig`, never read `extensions.json` yourself).
- `APP_NAME` is known only at run time: several agents ship the same extension.
- Lint: use `import type { ... }` for types (a separate statement, not inline `type` specifiers).
- Lint (`@cloudflare/oxlint-config`) rejects widening a known value to an open dictionary, even through a named alias.
  Shapes that pass:
  - build an object with conditional spreads, `{ a, ...(cond && { b }) } satisfies Attributes`, instead of assigning
    keys one by one to a `Record`;
  - return `Object.fromEntries(...) satisfies Headers` with no return type annotation;
  - parse JSON in harness tests with its helpers (`parseJsonLines`, `isJsonObject`, `str`) instead of
    `JSON.parse(...) as T`;
  - validate an `unknown` payload with `in` narrowing (`'key' in value && typeof value.key === 'string'`), as
    `blockedBody` in `packages/notify/src/index.ts` does, instead of `value as Record<string, unknown>`.
