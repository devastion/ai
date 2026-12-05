# Devastion's AI Candies

Home of my coding agent harnessing - skills, prompts, plugins and other goodies.

## Development

Node (latest in nixpkgs), pnpm, strict ESM TypeScript 7, Vitest, oxfmt and oxlint.

```sh
direnv allow
pnpm install
pnpm run check
```

## Repo-local Pi-Bolt

**Hammerspoon cutover:** Builds that include `agent/extensions/hammerspoon/` load the bridge
automatically. Before using one, disable any legacy `hs-bridge` loader and restart existing Pi
sessions; running both clients can disrupt registration and events. See the
[cutover and rollback checklist](agent/extensions/hammerspoon/README.md).

The native build is separate from the Nix-installed binary and does not require a system switch.
It currently supports Apple Silicon macOS only. It needs Node 26, pnpm, npm, Git, Python, tar,
rsync, Bash 4 or newer and the macOS build tools, plus the workspace dependencies and network
access. It downloads the Pi-Bolt release pinned in [release metadata](scripts/pi-bolt-release.json) and its npm dependencies.
It checks the source commit and runtime checksum, then compiles the repository's extensions into the executable.

```sh
pnpm run build:native
dist/bin/pi
```

The native build writes the runtime and its assets to `dist/bin/`. The `build` script remains the TypeScript-only build. Rebuild to pick up extension changes. Offline checks verified extension staging, not a full native build or executable startup.

The `pi:local` launcher is not implemented. The `package.json` entry points to an absent script and is not a usable command. Running `dist/bin/pi` uses Pi's normal profile and project-trust rules. It does not sandbox bundled extensions or block network access.

There is no release CLI or publication workflow. See the [release design](RELEASE-DESIGN.md) for the gates that a future implementation must enforce.

## Generate or refresh configuration

The `transpile` script generates a Pi agent directory for authoring. Its default destination is `dist/`. It keeps skill evals and test sources for development. It does not replace differing configuration or resource files in an existing tree. An identical repeat leaves the generated files unchanged.

If generated content changes or the generator reports a conflict, generate into a new path:

```sh
scratch="$(mktemp -d)" && pnpm run transpile --fresh "$scratch/config"
```

Review the new tree before using it as the agent directory. Do not copy it over an existing profile.

## Package runtime configuration

Use `--publish` to generate a separate runtime tree on disk, not to publish a release:

```sh
scratch="$(mktemp -d)" && pnpm run transpile --publish "$scratch/runtime"
```

Both `--fresh` and `--publish` require an explicit destination that does not exist, even if an existing directory is empty. The parent directory must already exist. If generation fails after creating the destination, the generator removes that new directory so you can retry.

Use an output tree that other users cannot write to. The generator checks directory ownership and POSIX mode bits, and allows sticky ancestors such as `/tmp`. Do not grant write access through ACLs or let another process running as your user modify the tree during generation.

The runtime tree excludes skill `evals/` directories, JavaScript and TypeScript test and spec files, and the authoring manifest. It retains runtime skill scripts, references, templates, and assets. The Nix `pi-bolt-config` package uses this mode and installs the tree under `share/pi-bolt`.

## Scripts

| Script | Action |
| --- | --- |
| `build` | Compile `agent/` to `dist/` with `tsconfig.build.json` |
| `build:native` | Download and build Pi-Bolt with the repository extensions into `dist/bin/` |
| `typecheck` | Type-check sources, tests and config files |
| `test` | Run Vitest once, then `test:skills` |
| `test:skills` | Run the `node:test` tests of the skill scripts |
| `lint` / `lint:fix` | Run oxlint with type-aware rules and type checking |
| `format` / `format:check` | Run oxfmt |
| `fetch-schemas` | Fetch the pi and pi-fff JSON Schemas into `agent/_schemas/*.schema.json`, then write TypeScript types to `agent/types/` |
| `transpile` | Generate an authoring tree in the layout of `$PI_CODING_AGENT_DIR` (defaults to `dist/`): `settings.json`, `mcp.json`, `keybindings.json`, `pi-fff.json`, `subagents.json`, `presets.json`, `AGENTS.md`, `APPEND_SYSTEM.md`, `agents/` rendered from `agent/registry.ts`, `prompts/` rendered from `agent/registry.ts`, and `skills/` (copy of `agent/skills/` with registered `SKILL.md` rendered from `skill.ts`; skill scripts and their tests stay `.ts` and run with `node`) |
| `fix` | Run `lint:fix`, then `format` |
| `check` | Run `format:check`, `lint`, `typecheck` and `test` |

## TypeScript configuration

| File | Purpose |
| --- | --- |
| `tsconfig.strict.json` | Shared strict compiler options |
| `tsconfig.json` | Editor and `typecheck`: all files, no emit |
| `tsconfig.build.json` | `build`: `agent/` without tests and skills, emits to `dist/` |

## Editor

TypeScript 7 has no `tsserver`. Use its built-in language server: `npx tsc --lsp --stdio`.
