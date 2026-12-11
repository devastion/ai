# Build and scripts

`scripts/build-bin.ts` builds the agents, and `scripts/verify-bin.ts` checks the binaries. Both read the agents from
`apps/agents/agent.config.ts` through `apps/agents/scripts/resolve-config.ts`, which is the only file that knows the
config's path.

## What `build-bin.ts` does

For each agent, in order:

1. Resolves and validates the config, then deploys `@devastion/plugins` once.
2. Generates the agent's plugin manifest.
3. Compiles Pi (the installed `@earendil-works/pi-coding-agent`, with the fork patches) and the manifest's extensions
   with stock Bun into `apps/agents/dist/<name>/`.
4. Copies Pi's assets and the bundled resources (`skills/`, `prompts/`) beside the binary. The `resources` extension
   finds them through `getPackageDir()`.
5. Writes the output `package.json` (`piConfig.name`, `piConfig.configDir`, `bin`), the bundled `defaults/settings.json`
   and `defaults/extensions.json`, and `extensions.schema.json`.
6. Renames the executable.

Notes on the parts that are not obvious:

- **Host packages resolve to Pi's copy.** The packages Pi provides to extensions are linked from `.stage/node_modules`
  to Pi's own copy. A second copy inside the plugins would be a second Pi, with duplicate classes and registries.
  `@sinclair/typebox` resolves to Pi's typebox, which Pi aliases for the extensions it loads
  (`core/extensions/virtual-modules.js`).
- **Pi's own dependencies** sit beside it, because pnpm puts a package's dependencies next to the package.
- **The unpatched copy is never compiled in.** Pi's `dist/bundle/` is a second, unpatched copy. The build fails if
  anything reaches it.
- **Worker paths are fixed.** Pi's compiled executable looks up its workers relative to the common directory of the
  entry points (`config.ts` `resolveCodemodeWorkerSpecifier`, `utils/image-resize.ts`). The build writes each worker at
  that path.
- **Extensions load after Pi's setup modules,** as Pi loads extensions after its own start.
- **The native platform helpers** of the build machine's platform are copied (pi-tui's `native-platform.ts`).
- **Binaries ignore the user's directory.** As Pi's `build-binaries.sh` does, no `bunfig.toml` or `.env` is read from
  the user's directory. The `package.json` beside the binary supplies the extension dependencies.
- **Worker stubs are one import.** Each worker source the build writes is a single `import` of Pi's compiled worker
  (`dist/utils/image-resize-worker.js`, `dist/extensions/codemode/worker.js`). It is output, not source.

## What `verify-bin.ts` checks

Per agent, it checks that `--version` runs and that:

- the branding in the output `package.json` and `--help` is the agent's;
- the bundled `settings.json` is a settings layer, and the user's `settings.json` overrides it;
- the interactive UI reaches the editor with no `Error:` line (in a private tmux server; skipped without tmux);
- the bundled settings enable `tool_search`;
- `extensions.schema.json` lists exactly the shipped extensions;
- with `resources`: every skill and prompt template beside the binary loads, and no prompt template shares a name with
  an extension command (the command would run instead).

Each case runs in a clean environment with only the variables the script sets, and its own temporary `HOME`, removed on
exit. A running Pi session exports `PI_*` variables that would change what the binary loads.

The environment includes a dummy API key. Print and RPC mode check that a model is available before they start, but no
check sends a request, so the key only has to pass that check.

## `bump-pi-version.ts`

Moves the workspace to another Pi release. It sets:

- the `@earendil-works/pi-coding-agent` catalog entry in `pnpm-workspace.yaml`;
- the exact peer dependency in every `packages/*/package.json` that has one;
- the `typebox` and `@earendil-works/pi-tui` versions, taken from that release's npm metadata, in the catalog and in every
  peer dependency on them.

It drops the old release's `@earendil-works/pi-coding-agent` `patchedDependencies` entry (not pi-tui's) but keeps its
patch file, then runs `vp install`. The sync-upstream skill re-applies the patches to the new release afterwards. Running
it twice is harmless.

## Plugin manifests

`apps/agents/scripts/gen-plugins.ts` writes the manifest that `build-bin.ts` compiles for each agent: the default export is
an `InlineExtension[]` of `{ name, factory }` to compile in, which the entry marks `builtin`.

```
node apps/agents/scripts/gen-plugins.ts --agent <name> --out <file>   one agent's extensions
node apps/agents/scripts/gen-plugins.ts --all [--check]             every @devastion/plugins dependency, into
                                                                    packages/plugins/plugins.ts (type checks)
```

`packages/plugins/plugins.ts` lists every dependency of `@devastion/plugins`, so `vp run check` type-checks them all. It is
generated and carries no header; `--check` fails when it is stale.

## Workspace settings

`pnpm-workspace.yaml` sets these, and each has a reason:

- `injectWorkspacePackages`: workspace packages are copied, not symlinked, because `pnpm deploy` of `@devastion/plugins`
  needs it.
- `autoInstallPeers: false` and `resolvePeersFromWorkspaceRoot: false`: extensions peer-depend on Pi. The catalog dev
  dependency satisfies that peer in development, and the build provides Pi's own copy in the binary, so the deploy must
  not carry a second one. Keeping the peer unresolved leaves Pi out of the deploy.
- `trustPolicy: no-downgrade`: refuse a version with weaker publish provenance than its predecessors.
- `blockExoticSubdeps: true`: refuse git or tarball URLs in transitive dependencies.
- `minimumReleaseAge: 0`: no release-age gate (pnpm's default is a day).
- `strictDepBuilds: true`: fail the install on a build script nobody approved instead of skipping it. `allowBuilds`
  approves `protobufjs` with its build script off, because its postinstall only prints version-scheme warnings.
- `engineStrict: true`: fail the install on a Node.js version outside `engines.node`.
- `runtimeOnFail: ignore`: Vite+ selects Node.js from `devEngines.runtime`, so pnpm must not download its own.

## Extension schemas

`gen-extensions-schema.ts` writes an agent's `extensions.schema.json` for editors. It imports only each extension's
`src/config.ts`, never Pi, so the build can run without loading Pi. Every property is optional in that schema, because
each `extensions.json` layer may set any subset of the options. Option names are keywords-safe: an option may be called
`required`.

## `edit-config.ts`

Adds an extension to `apps/agents/agent.config.ts`, to `defaults.extensions` or to the `extensions` of the agents given
with `--agent`. An agent without its own list gets a copy of the defaults plus the new extension.

It edits the parsed syntax tree (oxc), never with regular expressions, then formats the file with `vp fmt`. When the
config has a shape it cannot edit safely (spreads, computed keys, variables), it changes nothing, prints the edit to make
by hand and exits 3.

## Script conventions

- Scripts run with plain `node`, using native type stripping. Workspace packages are linked, not copied, so their `.ts`
  files stay outside `node_modules`.
- `apps/agents/scripts/cli.ts` holds the shared helpers. A failure ends the script with `error: <message>` and an exit
  code: 1 by default, 2 for usage errors. A lone `--` (from `vp run x -- …`) is dropped. `-h` and `--help` print the
  usage and exit 0.
- `scripts/` and `.agents/skills/*/scripts/` cannot resolve `@devastion/config` themselves, so they import the helpers
  from `apps/agents/scripts/cli.ts`.

## Docs deploy

`.github/workflows/docs.yml` builds the docs site (`apps/docs`) and deploys it to GitHub Pages. It runs by hand only, from
main. The repository's Pages source must be set to "GitHub Actions". Actions are pinned to release commits, with the release
in a trailing comment.

## Docs site plugins

`apps/docs/.vitepress/config.ts` loads these VitePress plugins:

| Plugin                         | What it adds                                                                     |
| ------------------------------ | -------------------------------------------------------------------------------- |
| `vitepress-sidebar`            | Builds the Guide, Integrations and Development sidebar groups from their folders |
| `vitepress-plugin-group-icons` | Icons on code groups and code block titles                                       |
| `vitepress-plugin-tabs`        | `:::tabs` / `== tab` containers                                                  |
| `vitepress-plugin-mermaid`     | ` ```mermaid ` code blocks rendered as diagrams                                  |
| `vitepress-plugin-llms`        | `llms.txt`, `llms-full.txt` and a Markdown copy of each page                     |

Sidebar labels come from each page's `sidebarTitle` frontmatter, or its first heading if it has none. The order is
the page list passed to `sidebarSection`. Extensions are the exception: their group follows the agent's `extensions`
list in `site.json`, so it lists only the documented agent's extensions, in that agent's order.

Placeholders such as `%agent%` are filled in twice. A `pre` Vite plugin handles the page source, which is also what
`vitepress-plugin-llms` reads. A markdown-it rule handles local search, which reads the files directly.

`vitepress-plugin-mermaid` declares a VitePress 1 peer dependency, so installs warn about the VitePress 2 alpha.
`mermaid` (11, the plugin's range) and `vue` (a peer of `vitepress-plugin-tabs`) are direct dev dependencies, because the
workspace does not install peers automatically.
