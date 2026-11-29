---
name: shell-script
description: Writes, ports and reviews shell scripts in the right dialect (POSIX sh, bash 5.3, macOS bash 3.2, zsh 5.9) so they pass shellcheck. Use when the user asks to write, scaffold, fix, port, convert, explain or review a shell script, bash, sh or zsh code, a CI script step or a wrapper script, or reports quoting, word splitting, bashism or cleanup bugs.
---

# Shell Script

Write shell that fails loudly, quotes correctly, cleans up after itself and matches the target dialect.

## Defaults

- Without a stated target for a new script, use `#!/usr/bin/env bash` and, on the second line, `set -euo pipefail`. State the choice. Use POSIX sh when the target has no bash.
- Lint with `shellcheck <file>`. Format with `shfmt -w <file>` if it is installed.
- Escape hatch: rewrite in Python when the threshold below is met.
- Never change the shebang of an existing file without asking. Report a mismatch between shebang and code instead.

## 1. Determine the dialect

Use the first rule that gives an answer.

1. The user names the dialect or the target shell.
2. The shebang of the file:

| Shebang | Dialect |
|---|---|
| `#!/bin/sh`, `#!/usr/bin/env sh`, `#!/bin/dash`, `#!/bin/ash` | POSIX sh |
| `#!/bin/bash` | bash. Use bash 3.2 rules if macOS is a target. |
| `#!/usr/bin/env bash` | bash. Use bash 3.2 rules if macOS is a target and the project does not document bash 4 or later. |
| `#!/usr/bin/env zsh`, `#!/bin/zsh` | zsh |

3. The file name:

| File | Dialect |
|---|---|
| `*.sh` without a shebang | POSIX sh |
| `*.bash` | bash 5.3 rules, unless rule 4 says macOS |
| `*.zsh`, `*.zsh-theme` | zsh |
| `.zshenv`, `.zprofile`, `.zshrc`, `.zlogin`, `.zlogout` | zsh configuration. Also load the `zsh-config` skill. |
| `.bashrc`, `.bash_profile` | bash, interactive configuration |
| `.profile` | POSIX sh |
| `*.ab` | Amber, not shell. Use the `amber` skill. |

4. Project context: `.editorconfig` (`shell_variant`), `.shellcheckrc` (`shell=`), CI images, existing scripts, a documented minimum bash version.
5. Still unclear: for a new script use the Defaults. For an existing file ask one question. Never guess between bash 3.2 and bash 5.3.

If the shebang and the code disagree (for example `#!/bin/sh` with `[[ ]]`), report the mismatch and ask before you change the shebang.

## 2. Load the standard

Read the reference for the dialect before you write code. Read only what the task needs.

| Dialect | Read |
|---|---|
| POSIX sh | `references/posix-sh.md` |
| bash 5.3 | `references/bash-5.3.md` |
| bash 3.2 (macOS `/bin/bash`) | `references/bash-3.2.md`, then `references/bash-5.3.md` for shared style rules |
| zsh 5.9 | `references/zsh-5.9.md` |

Also read:

- `references/dialect-matrix.md` when porting or when a feature's availability is unclear.
- `references/gotchas.md` when reviewing or debugging.
- `references/tooling.md` when running or recommending linters, formatters or tests.

## Workflow

1. Determine the dialect (section 1) and read its reference (section 2).
2. Write or edit the code with a `main` function and a final `main "$@"`.
3. Run the syntax check of the target shell (`sh -n`, `dash -n`, `bash -n`, `zsh -n`), then `shellcheck` for sh and bash, and `shfmt -d` when the project uses it. See `references/tooling.md`.
4. Fix every finding. Run again. Continue only at zero findings.
5. Run the script on a failing input and confirm a nonzero exit and a message on stderr.
6. Report which checks ran, which passed and which tools were missing. State which code was not executed.

### Structure

- Cleanup: `tmp=$(mktemp -d)` then `trap 'rm -rf "$tmp"' EXIT`. Set the trap right after creating the resource.
- Arguments: validate `$#` first, print usage to stderr, exit 2. Print usage to stdout for `-h`.
- Commands with variable parts use an array in bash and zsh: `args=(--flag "$value"); cmd "${args[@]}"`. Never build a command in a string and expand it unquoted or pass it to `eval`.
- Errors: `printf '%s: message\n' "$0" >&2`, then exit nonzero. Exit 0 for success, 1 for a general failure, 2 for wrong usage.
- One responsibility per short function. A partly downloaded script then cannot run partial commands.

## 3. Universal rules

These rules apply to every dialect. The dialect references add to them.

### Quoting and expansion

- Quote every expansion: `"$var"`, `"$(cmd)"`, `"$@"`. The zsh reference describes the only exceptions.
- Put `--` before operands that come from variables: `rm -- "$file"`.
- Never parse `ls` output. Use globs, or `find` with `-exec` or `-print0`.
- Use `$(...)`, never backticks.

### Output

- Use `printf '%s\n' "$x"` in sh and bash, `print -r -- "$x"` in zsh. Do not use `echo` for data.
- Send diagnostics to stderr. Prefix them with the script name.

### Variables and naming

- `lower_snake_case` for functions and local variables. `UPPER_SNAKE_CASE` only for exported variables and constants.
- Make constants read-only (`readonly`, `declare -r`, `typeset -r`). Declare function variables local where the dialect supports it.
- Never use a name that the shell reserves (`PATH`, `IFS`, `path` in zsh, `status` in zsh).

### Errors and cleanup

- Enable the strict mode that the dialect reference defines.
- Do not rely on `set -e` alone. Check the exit status of commands whose failure matters.
- Create temporary files with `mktemp`. Remove them in a trap.
- Check `cd` with `|| exit` (or `|| return` in functions).

### Security

- Never run `eval` on input that the script does not control.
- Validate every external input at the top of the script: arguments, environment, file contents.
- Never write credentials into scripts. Read them from the environment or a secrets tool.
- Do not pipe downloads into a shell (`curl ... | sh`). Download, verify, then run.
- Use `umask 077` before creating files that hold sensitive data.
- Use absolute paths or `command -v` checks for tools when the script runs with elevated privileges.

### Style

- Follow the project's configuration first: `.editorconfig`, `shfmt` flags, existing scripts.
- Without configuration, indent with 2 spaces and put `then` and `do` on the line of `if`, `for`, `while`.
- Write comments that explain why, not what. Keep lines under 100 characters.

### Switch to Python when any holds

- You need associative data beyond one flat map, or nested data such as JSON you transform (not just pass to `jq`).
- The script exceeds about 100 lines of logic.
- It needs arithmetic beyond integers, date handling, or retry and timeout logic.
- It needs unit tests.

State the reason. Do not convert an existing script without agreement.

## Pointers

| Focus | Mode | Default target | Reference |
|---|---|---|---|
| `new` | apply | none | `references/new.md` |
| `port` | apply | none | `references/port.md` |
| `review` | read-only | changed shell files in the branch | `references/review.md` |

With no focus, use the Defaults, sections 1 to 3 and the Workflow. `new` starts from the templates `templates/posix.sh`, `templates/bash.bash`, `templates/bash32.bash` and `templates/zsh.zsh`.

## Validation

`shellcheck` exits 0 with no disabled checks that you added without a reason, the syntax check passes, and the failing-input run exits nonzero.

## Gotchas

- `set -e` does not fire in `if` conditions, on the left of `&&` or `||`, or in a command substitution inside `local x=$(cmd)`. Declare first: `local x; x=$(cmd)`.
- `set -u` fails on an empty array in bash before 4.4. Use `${arr[@]+"${arr[@]}"}` if you must support it.
- `cmd | head` can fail with `pipefail` because of SIGPIPE.
- `$(...)` strips trailing newlines. `for f in $(ls)` and unquoted `$var` split on spaces. Use globs or `find -print0 | while IFS= read -r -d '' f`.
- A pipe into `while read` runs in a subshell, so variables set inside are lost. Use `done < <(cmd)`.
- Use `[[ ]]` in bash, and `--` before a variable that can start with a dash: `rm -rf -- "$dir"`.
- Guard destructive expansions: `rm -rf "${dir:?}/"*`.
- `trap ... EXIT` does not run on `kill -9`. Do not rely on it for locks without a stale-lock check.
- Do not silence shellcheck with a blanket `disable`. Add a one-line directive for one finding, with the reason.
