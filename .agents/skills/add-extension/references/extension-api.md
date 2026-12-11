# Extension API

Upstream docs (read them; do not write from memory):

- `vendor/pi/packages/coding-agent/docs/extensions.md`: factories, `pi.registerCommand`, events, `ctx` (`ctx.hasUI`, modes).
- `vendor/pi/packages/coding-agent/examples/extensions/`: working examples, such as `vendor/pi/packages/coding-agent/examples/extensions/commands.ts`.
- `vendor/pi-bolt/docs/PLUGINS.md`: compiling extensions in, the compatibility checklist, AOT limits.

Pitfalls found in this repo:

- Print mode (`--print`) has no UI: `ctx.ui.notify` does nothing. Write to `process.stdout` when `!ctx.hasUI`
  (`packages/hello-world/src/index.ts`).
- Print and RPC mode exit without a model. For credential-free checks, `scripts/verify-bin.sh` sets a dummy
  `ANTHROPIC_API_KEY`; commands run before any request.
- The binary is JIT-off: `bun:ffi` and heavy code loaded at run time do not work or run slowly. Avoid them, or build with
  `--jit on` deliberately (`vendor/pi-bolt/docs/BUILDING.md`).
- One module over 256 KB of bytecode stops the AOT build (a big literal): split data out.
- Never list `@earendil-works/pi-*` or `typebox` in `dependencies`: Pi provides them, and a copy would be a second Pi.
  `@devastion/config` is the one workspace dependency (`workspace:*`); it has no peer dependencies on purpose (a peer makes
  pnpm copy it instead of linking it, which breaks `pnpm deploy` and Node's type stripping).
- Options: `references/extension-config.md` (`defineExtensionConfig`, never read `extensions.json` yourself).
- `APP_NAME` is known only at run time: several agents ship the same extension.
- Lint: use `import type { ... }` for types (a separate statement, not inline `type` specifiers).
