# Shipping with Nix

Verified on aarch64-darwin with Pi-Bolt 1.4.0 on 2026-11-29. Not built on x86_64-linux: the release URLs exist, but the runtime hash and the build are untested there.

## Files

| File | Output | Content |
| --- | --- | --- |
| `flake.nix` | `packages.<sys>.{pi-bolt-config,pi-bolt-extensions,pi-bolt}`, `checks`, `homeManagerModules.pi-bolt`, `devShells`, `formatter` | Wiring. `pi-bolt` exists on aarch64-darwin only (the `runtimeHashes` set) |
| `nix/config.nix` | `pi-bolt-config` | Runs `node scripts/transpile.ts` and installs `dist/` to `$out/share/pi-bolt`. Needs only Node and `yaml`, so no pnpm fetch |
| `nix/extensions.nix` | `pi-bolt-extensions` | `extensions/<name>/`, `packages/pi-lib`, `node_modules/{@devastion/pi-lib,yaml}` and a generated `plugins.ts` manifest |
| `nix/pi-bolt.nix` | `pi-bolt` | Pi-Bolt built from its source with `scripts/build-pi.sh --plugins plugins.ts` |
| `nix/home-manager.nix` | `homeManagerModules.pi-bolt` | `programs.pi-bolt` |

## Why a manifest build

`pi-bolt compile` ties a compiled extension to its installed path and to each file's size and mtime, so it cannot work from the Nix store (spike, 2026-11-29):

- From the store install it fails with `EACCES` (it copies the read-only install and cannot remove it). From a writable copy it works: 13 extensions in 13 s.
- The result loads the extensions only from the exact path it compiled. With an empty agent directory, or a copy of `extensions/` elsewhere, they fall back to files and fail with `Cannot find module '@devastion/pi-lib'`.

A manifest build (`docs/PLUGINS.md`, `build-pi.sh --plugins`) makes them `builtin:<name>`. Checked: `pi-bolt doctor` with an empty agent directory lists all 27 repo extensions as compiled in.

## Build facts (`nix/pi-bolt.nix`)

- Sources: `fetchFromGitHub` at tag `bolt-v<version>`, `fetchNpmDeps` for `package-lock.json`, the release runtime `pi-bolt-runtime-<platform>-<arch>.tar.gz` with `fetchurl`. All are fixed-output hashes: update them on a version bump (set `lib.fakeHash`, build, copy the `got:` hash).
- `npm ci --ignore-scripts` runs by hand: `npmConfigHook` would run install scripts, and `canvas` needs `pkg-config`.
- `patchShebangs --build node_modules scripts`: the darwin sandbox forbids `/usr/bin/env`.
- `__darwinAllowLocalNetworking = true`: `build-pi.sh` records hot pages with a fake model on a localhost port. Even then the step fails ("no answer") in the sandbox, and the build goes on without `pi-bin.hot` (only a start-up page-order hint is lost).
- `dyld_info` is missing in the sandbox: the libsystem step is skipped, and `pi-bin` binds through `/usr/lib/libSystem.B.dylib` as before.
- Option `jit` selects the `--jit on` build.
- Build time: a few minutes.

## Module (`programs.pi-bolt`)

- Links `settings.json`, `keybindings.json`, `pi-fff.json`, `subagents.json`, `tasks-config.json`, `AGENTS.md`, `APPEND_SYSTEM.md` and the `agents/`, `prompts/`, `skills/` trees into `~/.config/pi/agent` with read-only store symlinks. Home Manager's `programs.pi-coding-agent` (enabled by the module) installs the package, with `bin/pi` and `bin/pi-bolt`, and exports `PI_CODING_AGENT_DIR`. `programs.pi-coding-agent.package` overrides the binary; `programs.pi-bolt.package` sets the default for both.
- `compileExtensions = true` (default): the package's compiled-in extensions. `false`: the module adds the store paths of `pi-bolt-extensions` to the `extensions` setting, and `package` must be a build without them. Checked: it evaluates, and the setting gains 13 entries.
- `extraSkills`, `extraPrompts`: more entries under `skills/` and `prompts/`. `agentDir`, `package`, `config`, `extensions` are options too.
- Not run: `home-manager switch`. Only evaluation and `nix build` of the files were checked.

## Limits

- Read-only `settings.json`: pi cannot save run-time changes (model switch, changelog version). Change them in `agent/settings.ts` and rebuild.
- The user's own `~/.pi/agent` data (sessions, `auth.json`) is not touched, but with `PI_CODING_AGENT_DIR` set they live in `~/.config/pi/agent`.
- `pi-bolt update` does not apply to a Nix install.
