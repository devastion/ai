---
name: pi-bolt
description: Compiles pi extensions into the Pi-Bolt executable with `pi-bolt compile`, writes AOT-friendly extension code, fixes compile failures, and ships a compiled build plus the generated `dist/` config through a Nix flake and home-manager module. Use when asked to compile, bundle or speed up extensions in pi-bolt, to fix "not compiled in", AOT, `maximumAOTCandidateBytecodeSize` or ENOENT-after-compile errors, or to package pi-bolt, `dist/` or a home-manager module for this repo. To write the extension itself, use pi-extension.
metadata:
  pi-bolt-version: "1.4.0"
  pi-version: "1.7.0"
  sources: "docs/PLUGINS.md, docs/TROUBLESHOOTING.md of the installed pi-bolt"
---

# Pi-Bolt

Pi-Bolt is pi compiled ahead of time. Extensions that are compiled in cost nothing to load and run as machine code. Extensions that are not compiled in still work: they load from their files on every start (jiti, then the interpreter on the default JIT-off build).

This guide targets Pi-Bolt 1.4.0 (Pi 1.7.0). Run `pi-bolt --version`. If it differs, read the installed `docs/PLUGINS.md` and `docs/TROUBLESHOOTING.md` (find them with `readlink -f "$(command -v pi-bolt)"`, then `../libexec/pi-bolt/docs/`).

## Decide

| Situation | Do |
| --- | --- |
| Extension in daily use, light factory | Compile it in |
| Under development or being tried | Load from files (`~/.pi/agent/extensions`, `pi -e`) |
| Heavy JavaScript work inside the extension | Compile it in, or use the JIT build |
| Project-local `.pi/extensions` | Cannot be compiled in. They always load from files |
| Compile fails for one extension | `pi-bolt compile --exclude <name>`, fix later |

Measure before and after: `PI_TIMING=1 pi-bolt -p hello`. Compiling removes load cost, not the work the factory does.

## Workflow

1. Write the extension with `pi-extension`. Keep to the code rules in [references/aot-code.md](references/aot-code.md).
2. Install it where pi finds it (agent directory `extensions/`, a path in the `extensions` setting, or a package).
3. Run `pi-bolt compile --list`. Nothing is downloaded or built. Check the names.
4. Run `pi-bolt compile` (add `--only a,b` or `--exclude x`). Read every "not compiled in" line.
5. Run `pi-bolt compile --status`, then start a session and confirm the extensions load without a "changed since it was compiled in" warning.

Command details, offline use, `--out` and update behaviour: [references/compile.md](references/compile.md). Errors: [references/troubleshooting.md](references/troubleshooting.md).

## Ship this repo with Nix

The repo ships two things through the flake: the runtime config tree from `transpile --publish` (settings, keybindings, agents, prompts, skills, `AGENTS.md`) and the extensions, either compiled into a pi-bolt build or as plain files. A home-manager module (`programs.pi-bolt`) links them into the agent directory. Read [references/nix.md](references/nix.md) before changing `flake.nix` or `nix/`.

## Rules

- Never edit `dist/` by hand. Run `pnpm run transpile` (see `pi-code-style` `references/generating.md`).
- Do not compile into a Nix-installed binary in place: the store is read-only. Use `pi-bolt compile --out DIR`.
- `pi-bolt update` installs the release build without compiled-in extensions. Compile again after an update.
- Report a compile as successful only when `--status` lists the extensions as compiled in.

## Verify

- `pi-bolt compile --status` lists each extension as compiled in.
- `BUN_STATIC_HEAP_VERBOSE=1 pi-bolt --version 2>&1 | grep "image registered"` prints `true` (executables built from a manifest; also works on a compile `--out` build).
- `PI_TIMING=1 pi-bolt -p hello` shows each extension's factory time.
