---
name: pi-package
description: Creates, changes and debugs pi packages that bundle extensions, skills, prompts and themes for install through npm, git or a local path — the `pi` manifest in package.json, peer dependencies, install and filtering. Use when asked to bundle or share a harness, publish or install a pi package, fix `pi install` or `pi list` problems, or filter package resources in settings. For compiling extensions into the binary or shipping through Nix, use pi-bolt. For naming, use pi-code-style.
metadata:
  pi-version: "1.7.0"
---

# Pi package

A package bundles resources so another machine can install them. Read [references/package.md](references/package.md) for the manifest, dependencies, install commands and filtering. Naming and publishing rules: `pi-code-style` (`references/style-guide.md` §6).

## Workflow

1. Copy `templates/package/`. Replace the tokens, then replace or delete the examples.
2. Add resources under `extensions/`, `skills/` and `prompts/`. Build each with its skill: `pi-extension`, `pi-skill`, `pi-prompt`.
3. Keep host packages (`@earendil-works/*`, `typebox`) in `peerDependencies` as `"*"`.
4. Run `pi install ./<dir>`, then check `pi list`, `pi config` and `/reload`.

## In this repo

The root `package.json` is the private workspace package `@devastion/ai`. Pi loads generated output from `dist/` through its `pi` key. Add resources by generating them (`pnpm run transpile`), then point `pi.*` at `dist/`. Shipping through Nix and compiling extensions: `pi-bolt`.

## Template tokens

| Token | Meaning | Format |
| --- | --- | --- |
| `__NAME__` | Package and example resource name | kebab-case, `@scope/pi-<thing>` if published |
| `__DESCRIPTION__` | One sentence | plain text |

`grep -rn "__[A-Z_]*__"` must return nothing when you finish.

## Done means

- `pi list` shows the package with no dependency warning.
- `pi config` lists each declared resource, and each loads on `/reload`.
- For a publish: `npm pack --dry-run` lists exactly what should ship, and the user approved the publish.
