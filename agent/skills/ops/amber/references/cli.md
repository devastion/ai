# CLI, targets, and runtime (Amber 0.6.0-alpha)

## Subcommands

| Command | Purpose |
|---|---|
| `amber run <file.ab> [args...]` | Compile and run. `-` reads the script from stdin |
| `amber check <file.ab>` | Parse and type-check only. Prints errors and warnings |
| `amber build <file.ab> [out.sh]` | Compile. Output `-` (or no output) writes to stdout |
| `amber test [path] [--test-case PREFIX]` | Run `test` blocks (see `testing.md`) |
| `amber eval '<code>'` | Compile and run a code fragment |
| `amber docs <file.ab>` | Generate docs from `///` comments into `docs/` |
| `amber completion` | Print a shell completion script |
| `amber <file.ab> [args...]` | Same as `amber run` (also used by the `#!/usr/bin/env amber` shebang) |

Options:

| Option | Commands | Effect |
|---|---|---|
| `--target <shell>` | run, check, build, test, eval | Target shell (see below) |
| `--minify` | build only | Minifies the output |
| `--no-proc <name>` | run, check, build, test | Disables a postprocessor (`bshchk`). Accepts wildcards such as `"*"`. Repeatable |
| `-V`, `--version` | — | Prints the compiler version |

## Targets

| `--target` value | Shell | Use for |
|---|---|---|
| `bash-4.3` (alias `bash`) | Bash 4.3 and newer | Linux servers, CI |
| `bash-3.2` | Bash 3.2 and newer | Stock macOS `/bin/bash`, the most portable Bash output |
| `zsh` | Zsh (runs with `emulate ksh`) | macOS default shell |
| `ksh` | KornShell | Legacy Unix |

- `bash3.2` (without the hyphen) is **not** a valid value.
- Without `--target`, the compiler targets the shell it runs under, and falls back to `bash-4.3`. Always pass `--target`, so the same source gives the same output on every machine.
- The generated script starts with the shebang for the chosen shell.
- POSIX `sh` (dash, busybox ash) is not a supported target.
- Code that must run on several shells: build and test once per target.

```sh
amber build --target bash-4.3 deploy.ab dist/deploy.sh
amber build --target bash-3.2 deploy.ab dist/deploy-macos.sh
```

## Environment variables

| Variable | Effect |
|---|---|
| `AMBER_NO_OPTIMIZE=1` | Disables the optimizer. Useful when you debug generated code |
| `AMBER_HEADER=<path>` | Replaces the generated header with the contents of the file at `<path>`. Placeholders: `{{ version }}`, `{{ shell }}` |
| `AMBER_FOOTER=<path>` | Appends the contents of the file at `<path>`. Placeholder: `{{ version }}` |

`AMBER_HEADER` and `AMBER_FOOTER` take **file paths**, not text.

## Runtime dependencies of compiled scripts

The output needs only the target shell, plus the external programs the script uses:

- Programs called in `$ ... $` commands.
- `bc` for any `Num` arithmetic. `Int` arithmetic is native.
- Tools used by stdlib functions (see the table at the end of `stdlib.md`).
- `sudo` or `doas` if the script uses the `sudo` modifier and runs as a non-root user.

The optional `bshchk` postprocessor (installed separately) adds a runtime check that the external commands exist. `--no-proc bshchk` disables it.

## ShellCheck

Run `shellcheck` on the generated script as an extra check. The compiler aims for ShellCheck-clean output, but does not guarantee it. Report findings in generated code as compiler issues. Do not edit the generated `.sh` by hand: change the `.ab` source and rebuild.

## Generated files

- Commit the `.ab` source. Treat the generated `.sh` as a build artifact, unless the project distributes it.
- If the project ships generated scripts, rebuild them in CI with a fixed compiler version and fixed `--target` values, and fail the build if the committed output differs.
