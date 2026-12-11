# Extension API

Upstream docs (read them; do not write from memory):

- `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`: factories, `pi.registerCommand`, events, `ctx` (`ctx.hasUI`, modes).
- `node_modules/@earendil-works/pi-coding-agent/examples/extensions/`: working examples, such as `commands.ts`.

Pitfalls found in this repo:

- Print mode (`--print`) has no UI: `ctx.ui.notify` does nothing. Write to `process.stdout` when `!ctx.hasUI`
  (`packages/hello-world/src/index.ts`).
- Print and RPC mode exit without a model. For credential-free checks, `scripts/verify-bin.ts` sets a dummy
  `ANTHROPIC_API_KEY`; commands run before any request.
- Never list `@earendil-works/pi-*` or `typebox` in `dependencies`: Pi provides them, and a copy would be a second Pi.
  `@devastion/config` is a workspace dependency (`workspace:*`) with no peer dependencies on purpose (a peer makes
  pnpm copy it instead of linking it, which breaks `pnpm deploy` and Node's type stripping).
- Ask the user and show state only through the UI kit, `@devastion/ui` (`apps/docs/development/ui.md`): its dialogs
  instead of `ctx.ui.select`/`confirm`/`input`/`editor`/`custom`, its display helpers for status and widget text. It
  is a `workspace:*` dependency with the same exact Pi peers as an extension; its dialogs announce the User wait.
- Options: `references/extension-config.md` (`defineExtensionConfig`, never read `extensions.json` yourself).
- `APP_NAME` is known only at run time: several agents ship the same extension.
- Lint: use `import type { ... }` for types (a separate statement, not inline `type` specifiers).
