# Getting started

This guide builds the Pi configuration from this repository and links it into
the directory selected by `PI_CODING_AGENT_DIR`. The linker's fallback is `~/.config/pi/agent`. Stock Pi uses `~/.pi/agent` when the variable is unset. Set `PI_CODING_AGENT_DIR` in the shell that runs both the linker and Pi to select the same directory.

## Requirements

- Node.js 26.15.0 and pnpm 12.28.0. The versions are pinned in `package.json`.
- Git.
- Pi, the `@earendil-works/pi-coding-agent` CLI (pinned in `package.json`).
- Optional: `ast-grep` (the `ast-grep` binary) for `structural_search`, `gh` for
  the `github` tool, and `nvim` for the Neovim editor mode.

## Install

```sh
pnpm install --frozen-lockfile
```

Use `--frozen-lockfile` so the install matches `pnpm-lock.yaml`.

## Build

```sh
pnpm run build
```

This exports the settings, keybindings, skills, prompts, agents and instructions
of enabled domains into `dist/agent/`. The build does not create profile links. See [Agent directory › Build](./agent/index.md#build).

To update only skills, prompts, agents and instructions:

```sh
pnpm run build --resources-only
```

## Link

```sh
pnpm run link:pi
```

The link step creates symlinks in the selected agent directory that point at `dist/agent/`
and at the extension sources. Existing files that are not symlinks from this
checkout are reported and left alone. Pass `--force` to replace them.

`pnpm run build:link` runs the build and then the link.

### Hosts with a Nix-managed `settings.json`

On machines where `~/nix-config` writes `settings.json` and `keybindings.json`,
link only the resources:

```sh
pnpm run link:pi -- --resources-only
```

See [Agent directory › Link](./agent/index.md#link) for every flag.

## Start Pi

Start Pi as usual, then run:

| Command     | Check                                           |
| ----------- | ----------------------------------------------- |
| `/reload`   | Loads the linked configuration.                 |
| `/packages` | Lists the checkout's domains and resources.     |
| `/doctor`   | Compares the running install with the checkout. |

If `/doctor` reports a difference, run the build and link again, then `/reload`.

## Change the configuration

1. Edit `apps/pi/` or `domains/<name>/`. Select domains in `domains/registry.ts`. Do not edit `dist/agent/` or linked files.
2. Run `pnpm run build --resources-only` for skills, prompts, agents or
   instructions. Run `pnpm run build` for settings or keybindings.
3. Extensions are linked to their source, so `/reload` is enough for an edited
   extension. Linking is only needed for a new file.
4. Run `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check`.

Link again after adding or disabling a domain. If a resource was deleted, review any stale checkout links reported by the linker and remove them manually. `--unlink` removes all matching links for the selected resources, not just stale ones.

## Preview these docs

Run VitePress from the docs workspace:

```sh
pnpm --filter @devastion/ai-docs run dev
pnpm --filter @devastion/ai-docs run build
```

The site is published to GitHub Pages from `main` (see [Repository › CI](./repository.md#ci)).

## Next

- [Repository](./repository.md): layout, scripts and checks.
- [Agent directory](./agent/index.md): how the source reaches Pi.
- [Configuration](./agent/configuration.md): settings, models and keybindings.
