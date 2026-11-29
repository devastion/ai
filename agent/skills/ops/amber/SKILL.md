---
name: amber
description: Creates, reviews and updates Amber (amber-lang, .ab) scripts that compile to Bash, Zsh or Ksh. Covers Amber 0.6.0-alpha syntax, failure handling, builtins, stdlib and the CLI. Use when the user asks to write, fix, review or compile a .ab file or an Amber script, or mentions amber-lang.
---

# Amber (amber-lang) 0.6.0-alpha

Amber is a statically typed language that compiles to shell scripts. Source files use the `.ab` extension. This skill targets **Amber 0.6.0-alpha only**. Every rule in this skill was checked against the compiler source at the `0.6.0-alpha` tag, not only the docs.

- Docs: https://docs.amber-lang.com/0.6.0-alpha
- Source: https://github.com/amber-lang/amber/tree/0.6.0-alpha

## Ground rules

1. The compiler is the source of truth. The docs contain wrong examples. `references/doc-inconsistencies.md` lists them with the verified behavior. When a rule here conflicts with compiler output, follow the compiler and tell the user.
2. Run `amber --version` before validating. If the version is not `0.6.x`, tell the user that this skill may not apply.
3. Never claim a script compiles or passes tests unless you ran the compiler. If `amber` is not installed, say so and give the user the commands to run.
4. When you update a script, keep its existing style: naming, import style, main-block layout, comment density.
5. Always pass `--target` explicitly. Without it, the compiler targets the shell it runs under, so output differs between machines.

## Which file to load

| Task | Load |
|---|---|
| Any Amber code | `references/language.md`, `references/error-handling.md` |
| Shell commands, `$ ... $`, `sudo` | `references/commands.md` |
| Builtins (`echo`, `cd`, `rm`, `ls`, `lines`, ...) | `references/builtins.md` |
| Stdlib (`std/text`, `std/fs`, `std/env`, ...) | `references/stdlib.md` |
| Tests | `references/testing.md` |
| Build, targets, env vars, runtime dependencies | `references/cli.md` |
| Review | `references/review-checklist.md`, `templates/report.md` |
| Docs and compiler disagree | `references/doc-inconsistencies.md` |
| A complete idiomatic program | `assets/examples/backup-rotator.ab` |

## Workflows

### Create a script

1. Ask only about things that change correctness:
   - Target shell: `bash` (= `bash-4.3`), `bash-3.2` (stock macOS Bash), `zsh`, or `ksh`.
   - Required external commands.
   - Whether root is needed.
   - Script arguments.
2. Copy `templates/script.ab` for an executable script, or `templates/library.ab` for an importable module.
3. Keep this order in the file: shebang, imports, `pub` constants, functions, `test` blocks, `main` block.
4. Put executable logic in `main`. Code outside `main` also runs when another file imports this one.
5. Declare a type for every parameter and every return type. A failable function's return type ends in `?`.
6. Handle every failable call (see `references/error-handling.md`). Prefer `?` or a `failed` block. Use `trust` only with a comment that says why failure is acceptable.
7. Use a builtin or stdlib function when one exists, instead of a raw `$ ... $` command.
8. Validate with `scripts/validate-script.sh` (see "Validation").
9. Fix every error. Fix every warning, or write a comment that justifies it.

### Review a script

1. Read the whole file. Run `scripts/validate-script.sh` if `amber` is available. Report compiler output first.
2. Go through `references/review-checklist.md`.
3. Write the report in the format of `templates/report.md`. Severities:
   - **error**: does not compile on 0.6.0-alpha, or produces wrong behavior.
   - **risk**: silent failure, injection, data loss, or a portability problem.
   - **style**: compiler warnings and idioms.
4. Separate confirmed defects (compiler output, clear rule violations) from suspected defects (behavior you could not run).
5. If the user asks, compile the script and inspect the generated shell code for unquoted expansions and external dependencies (`bc`, `sed`, `curl`).

### Update a script

1. Read the file and the code that calls the parts you will change.
2. Make the requested change with the smallest diff.
3. Do not change public signatures (`pub fun`, `pub const`) unless the user approves it.
4. Re-run `scripts/validate-script.sh`.

## Validation

```sh
scripts/validate-script.sh path/to/script.ab                 # default target: bash
scripts/validate-script.sh --target bash-3.2 path/to/script.ab
scripts/validate-script.sh --target bash --target zsh path/to/script.ab
```

The path is relative to this skill's directory. The script runs `amber check`, then `amber build` for each target, then `shellcheck` on each output (if installed), then `amber test` (if the file has `test` blocks). It names each missing tool and exits non-zero if any step fails. `--strict` also fails on compiler warnings and ShellCheck findings. `--keep` keeps the generated scripts for inspection.

Manual equivalent:

```sh
amber check --target bash script.ab
amber build --target bash script.ab script.sh
shellcheck script.sh
amber test script.ab
```

## Rules most often broken

- Builtins need parentheses: `echo("x")`, `exit(1)`.
- A failable call needs `?`, `failed`, `succeeded`, `exited`, or `trust`. You cannot combine `trust` and `?`.
- Interpolation in commands is **not** quoted. Write `$ rm "{path}" $`, not `$ rm {path} $`.
- `as` does not convert values at runtime. Use `parse_int` / `parse_num` for `Text`, and `math_floor` / `math_round` for `Num` to `Int`.
- `Text + Int` is an error. Use interpolation: `"count: {n}"`.
- In `test` blocks, write `assert(...)?`. Without `?`, a failed assertion is ignored.
- Same-scope redeclaration is an error. Reassign without `let`.
- An out-of-bounds array index stops the script. Check `len(arr)` first.

## Gotchas

- The files in `templates/` and `assets/examples/` have never been compiled. Run `scripts/validate-script.sh` on them before you trust them, and fix what the compiler reports.
- For hand-written shell (`.sh`, bash, zsh), use the `shell-script` skill. A `.ab` file stays with this skill.
