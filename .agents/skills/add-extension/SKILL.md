---
name: add-extension
description: Scaffold a new compiled-in Pi extension package under packages/, wire it into the plugins package and apps/agents/agent.config.ts; use when adding a command, tool or event handler to the agents.
---

# Add an extension

1. Decide extension or fork patch: read `../fork-patch/references/extension-or-patch.md`. Default to an extension.
2. Pick the name: kebab-case, no prefix. The package becomes `<scope>/<name>` (`scope` in `apps/agents/agent.config.ts`), in
   `packages/<name>/`. `plugins` and `config` are reserved.
3. Scaffold and wire it:

   ```bash
   .agents/skills/add-extension/scripts/add.ts <name>                    # every agent that uses the defaults
   .agents/skills/add-extension/scripts/add.ts <name> --agent <agent>    # only these agents (repeatable)
   ```

   `scripts/add.ts` renders `templates/extension/` into `packages/<name>/` (`package.json`, `README.md`, `src/index.ts`,
   `src/config.ts`), adds
   `"<scope>/<name>": "workspace:*"` to `packages/plugins/package.json`, runs `vp install`, adds `<name>` to
   `defaults.extensions` (or to the given agents' `extensions`) in `apps/agents/agent.config.ts` with
   `apps/agents/scripts/edit-config.ts`, regenerates `packages/plugins/plugins.ts` and runs `vp run check`. When the
   config is a shape `edit-config.ts` cannot edit safely, it changes nothing, prints the edit to make by hand and exits 3.

4. Define the options in `packages/<name>/src/config.ts`: read `references/extension-config.md`. Every option has a
   `default` and a `description`; the file imports TypeBox and `@devastion/config` types only, never Pi.
5. Fill in `packages/<name>/src/index.ts`. Read `references/extension-api.md` first; use the API exactly as
   `vendor/pi/packages/coding-agent/docs/extensions.md` documents it. Read options only through
   `defineExtensionConfig(pi, { name, schema })`: never read `extensions.json` yourself (Oxlint `paths/no-extensions-json` fails).
6. Follow the directory rules in `references/xdg-paths.md`: only the exported resolvers, files under
   `<category>/extensions/<name>/`, no `os`, `HOME`, `XDG_*` or `~/`.
7. Keep the package shape that `templates/extension/package.json.tmpl` scaffolded: Pi and `typebox` stay exact peer
   dependencies, never `dependencies`. Import Pi only by its `@earendil-works/pi-*` names.
8. Avoid `bun:ffi` and heavy run-time loading: the binary is JIT-off (`references/extension-api.md`).
9. Run `vp run check`, then build and verify: `../build-and-verify/SKILL.md`. The build ships the extension in the agents
   that list it, and adds its schema to their `extensions.schema.json`.

## Checklist

- [ ] Extension, not fork patch (decision guide read)
- [ ] `add.ts <name>` passed (or the printed config edit made by hand)
- [ ] `src/config.ts`: every option has a default and a description; the `ExtensionConfigs` augmentation names `<name>`
- [ ] Options read with `defineExtensionConfig`; code follows `vendor/pi/packages/coding-agent/docs/extensions.md`; types
      imported with `import type`
- [ ] No `os`/`HOME`/`XDG_*`/`~/`; files under `<category>/extensions/<name>/`
- [ ] `vp run check` passes (it includes the generated-manifest check)
- [ ] `.agents/skills/build-and-verify/scripts/run.sh` passes and the command works in the binary
