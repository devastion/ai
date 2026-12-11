---
name: add-extension
description: Scaffold a new compiled-in Pi extension package under packages/ and wire it into the plugin manifest; use when adding a command, tool or event handler to the binary.
---

# Add an extension

1. Decide extension or fork patch: read `../fork-patch/references/extension-or-patch.md`. Default to an extension.
2. Pick the name: kebab-case, no prefix. The package becomes `@devastion/<name>` (scope from `brand.config.json`),
   in `packages/<name>/`. `plugins` is reserved.
3. Scaffold and wire it:

   ```bash
   .agents/skills/add-extension/scripts/add.sh <name>
   ```

   `scripts/add.sh` renders `templates/extension/` into `packages/<name>/`, adds `"@devastion/<name>": "workspace:*"`
   to `packages/plugins/package.json`, inserts the import and the `{ name, factory }` entry after the
   `// @extensions:imports` and `// @extensions:list` markers in `packages/plugins/plugins.ts`, then runs
   `vp install` and `vp run check`.

4. Fill in `packages/<name>/src/index.ts`. Read `references/extension-api.md` first; use the API exactly as
   `vendor/pi/packages/coding-agent/docs/extensions.md` documents it.
5. Follow the directory rules in `references/xdg-paths.md`: only the exported resolvers, files under
   `<category>/extensions/<name>/`, no `os`, `HOME`, `XDG_*` or `~/`.
6. Keep the package shape: `exports` → `./src/index.ts` (TypeScript source, no build), peer dependency
   `@earendil-works/pi-coding-agent` pinned to the fork's exact version, dev dependency
   `link:../../vendor/pi/packages/coding-agent`. Import Pi only by its `@earendil-works/pi-*` names.
7. Avoid `bun:ffi` and heavy run-time loading: the binary is JIT-off (`references/extension-api.md`).
8. Run `vp run check`, then build and verify: `../build-and-verify/SKILL.md`.

## Checklist

- [ ] Extension, not fork patch (decision guide read)
- [ ] `add.sh <name>` passed
- [ ] Code follows `vendor/pi/packages/coding-agent/docs/extensions.md`; types imported with `import type`
- [ ] No `os`/`HOME`/`XDG_*`/`~/`; files under `<category>/extensions/<name>/`
- [ ] `vp run check` passes
- [ ] `.agents/skills/build-and-verify/scripts/run.sh` passes and the command works in the binary
