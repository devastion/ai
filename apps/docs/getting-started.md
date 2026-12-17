# Getting started

This guide builds the Pi configuration from this repository and links it into
the Pi agent directory, `~/.config/pi/agent`.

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
of enabled packages into `dist/agent/`. Nothing is written to `~/.config/pi/agent`
yet. See [Agent directory › Build](./agent/index.md#build).

To update only skills, prompts, agents and instructions:

```sh
pnpm run build --resources-only
```

## Link

```sh
node scripts/link.ts
```

The link step creates symlinks in `~/.config/pi/agent` that point at `dist/agent/`
and at the extension sources. Existing files that are not symlinks from this
checkout are reported and left alone. Pass `--force` to replace them.

`pnpm run build:link` runs the build and then the link.

### Hosts with a Nix-managed `settings.json`

On machines where `~/nix-config` writes `settings.json` and `keybindings.json`,
link only the resources:

```sh
node scripts/link.ts --resources-only
```

See [Agent directory › Link](./agent/index.md#link) for every flag.

## Start Pi

Start Pi as usual, then run:

| Command     | Check                                           |
| ----------- | ----------------------------------------------- |
| `/reload`   | Loads the linked configuration.                 |
| `/packages` | Lists the loaded packages and their resources.  |
| `/doctor`   | Compares the running install with the checkout. |

If `/doctor` reports a difference, run the build and link again, then `/reload`.

## Change the configuration

1. Edit the source in `apps/pi/`. Do not edit `dist/agent/` or the files in
   `~/.config/pi/agent`.
2. Run `pnpm run build --resources-only` for skills, prompts, agents or
   instructions. Run `pnpm run build` for settings or keybindings.
3. Extensions are linked to their source, so `/reload` is enough for an edited
   extension. Linking is only needed for a new file.
4. Run `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check`.

Adding an extension or package needs a link. For a removed extension, run
`node scripts/link.ts --unlink` before deleting the source, so its link into
this checkout is removed. Check `~/.config/pi/agent/extensions/` afterwards;
this step was not run here.

## Preview these docs

The docs are built with VitePress from `docs/`:

```sh
pnpm exec vitepress dev docs      # local preview with live reload
pnpm exec vitepress build docs    # static build to docs/.vitepress/dist
```

The site is published to GitHub Pages from `main` (see [Repository › CI](./repository.md#ci)).

## Next

- [Repository](./repository.md): layout, scripts and checks.
- [Agent directory](./agent/index.md): how the source reaches Pi.
- [Configuration](./agent/configuration.md): settings, models and keybindings.
