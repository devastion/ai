# Agent directory

`apps/pi/` owns the Pi configuration and installation scripts. Pi never reads
configuration sources in place. `apps/pi/scripts/build.ts` exports static
resources to `dist/agent/`, and `apps/pi/scripts/link.ts` symlinks exports and
extension sources into the Pi
agent directory, `~/.config/pi/agent`.

## Layout

| Path                     | Contents                                                                          |
| ------------------------ | --------------------------------------------------------------------------------- |
| `config/settings.ts`     | Pi settings, exported as `settings.json`                                          |
| `config/keybindings.ts`  | Keybinding overrides, exported as `keybindings.json`                              |
| `config/models.ts`       | Model list, thinking levels, context sizes and router targets                     |
| `config/mcp.ts`          | MCP server definitions                                                            |
| `../domains/registry.ts` | Domain requirements and enablement                                                |
| `instructions/`          | `AGENTS.md` (global instructions) and `APPEND_SYSTEM.md` (appended system prompt) |
| `extensions/`            | Global extensions, loaded regardless of packages                                  |
| `lib/`                   | Helpers shared by extensions, scripts and evals; `lib/ui/` holds TUI components   |
| `domains/<name>/`        | Domain resources with `skills/`, `prompts/`, `agents/`, `extensions/` and `lib/`  |
| `tests/`                 | Vitest tests                                                                      |
| `package.json`           | Pi package manifest pointing at the extension, skill and prompt directories       |

See [Configuration](./configuration.md) for the first five files,
[Packages](./packages.md) for the registry and resource formats, and
[Extensions](./extensions.md) for `extensions/` and `lib/`.

## How the configuration reaches Pi

```text
apps/pi/               apps/pi/scripts/build.ts          dist/agent/          apps/pi/scripts/link.ts      ~/.config/pi/agent/
  config/settings.ts ─────────────────────────▶  settings.json    ──────────────────────▶  settings.json      (symlink)
  config/keybindings.ts ─────────────────────▶  keybindings.json ──────────────────────▶  keybindings.json   (symlink)
  instructions/*.md ─────────────────────────▶  AGENTS.md, APPEND_SYSTEM.md ───────────▶  same names         (symlinks)
  domains/*/skills ─────────────────────────▶  skills/<name>/   ──────────────────────▶  skills/<name>/…    (file symlinks)
  domains/*/prompts ────────────────────────▶  prompts/<name>.md ─────────────────────▶  prompts/<name>.md  (symlink)
  domains/*/agents ─────────────────────────▶  agents/<name>.md ──────────────────────▶  agents/<name>.md   (symlink)
  extensions/, domains/*/extensions ─────────────────────────────────────────────────▶  extensions/<name>  (symlink to source)
```

`config/settings.ts` sets `extensions`, `prompts` and `skills` to `extensions/*`,
`prompts/*` and `skills/*`, so Pi loads whatever is linked into those
directories of the agent directory.

Extensions are not copied. Each link points at the source file or directory, so
an edit to an existing extension takes effect after `/reload` without a build.
Prompts, agents and skills are copied into `dist/` first, so edits to them need
a build.

### Build

```sh
pnpm run build                   # resources, instructions, settings.json and keybindings.json
pnpm run build --resources-only  # resources and instructions only
```

The build:

1. Discovers every resource in `apps/pi/extensions/` and the registered resource bundles
   (see [Packages › Discovery](./packages.md#discovery)) and validates them with
   `scripts/resources.ts`.
2. Copies skills, prompts and agents of enabled packages to
   `dist/skills/`, `dist/prompts/` and `dist/agents/`. Test files
   (`*.test.ts`) inside skill directories are skipped.
3. Copies `instructions/AGENTS.md` and `instructions/APPEND_SYSTEM.md` to the
   top of `dist/`. They live under `instructions/` so that the source
   `AGENTS.md` is not picked up as project context when Pi runs inside this
   checkout.
4. Unless `--resources-only` is set, serializes `config/settings.ts` and
   `config/keybindings.ts` to JSON.

Each file is written to a temporary name and renamed into place. The build
refuses to write through a symlink, a hard link or a non-directory, and stops if
an output path resolves to a live Pi config file: the agent directory’s
`settings.json`, `keybindings.json`, `pi-fff.json`, `mcp-adapter.json` and
`prompt-template-model.json`, a project `.pi/settings.json`, or the pi-lens
config.

The build only adds and replaces files. It never deletes, so output from a
disabled package or a removed resource stays in `dist/` until you delete it.
The link step does not link resources of disabled packages, whatever is in
`dist/`.

### Link

```sh
node apps/pi/scripts/link.ts                       # everything in dist/ plus all resources
node apps/pi/scripts/link.ts --resources-only      # instructions and resources only
node apps/pi/scripts/link.ts --extension editor    # limit extension links (repeatable)
node apps/pi/scripts/link.ts --force               # replace existing files or foreign links
node apps/pi/scripts/link.ts --unlink              # remove links that point into this checkout
```

The link step targets `~/.config/pi/agent`; it does not read
`PI_CODING_AGENT_DIR`. For each item it:

- creates the symlink when the target does not exist;
- leaves it alone when it already points at the right source;
- reports `Skipped <path>: already exists` and sets a non-zero exit code when
  something else is there, unless `--force` is given;
- removes links owned by this checkout for resources of disabled packages.

`--resources-only` skips every top-level file in `dist/` except `AGENTS.md`
and `APPEND_SYSTEM.md`. Use it when `~/nix-config` (`modules/features/ai/pi.nix`)
owns `settings.json` or `keybindings.json`. The script also refuses to run when
the export and the agent directory overlap.

After linking, run `/reload` in Pi. `/packages` lists the loaded packages and
`/doctor` compares the running install with the sources in this checkout.

## Instructions

| File                            | Role in Pi                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `instructions/AGENTS.md`        | Global context file: environment, Pi config ownership, delegation, Git and code style     |
| `instructions/APPEND_SYSTEM.md` | Appended to the system prompt: safeguards, evidence, scope, decisions and reporting rules |

A trusted project’s `.pi/APPEND_SYSTEM.md` replaces the global
`APPEND_SYSTEM.md`, so keep critical restrictions in runtime controls such as
the [permissions extension](./extensions.md#safety) as well.

## Package manifest

`apps/pi/package.json` is named `@devastion/pi` and declares a `pi` field:

```json
{
  "extensions": ["./extensions", "./domains/*/extensions"],
  "skills": ["./domains/*/skills"],
  "prompts": ["./domains/*/prompts"]
}
```

The resource registry and discovery implementation live in
`packages/resources/`; the build and link steps use those sources.
