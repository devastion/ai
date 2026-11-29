# Gotchas

Use this list during reviews and debugging. Each entry names the dialects it affects.

## Quoting and expansion

| # | Dialects | Problem | Fix |
|---|---|---|---|
| Q1 | sh, bash | Unquoted `$var` splits on `IFS` and globs | Quote: `"$var"` |
| Q2 | all | Unquoted `$(cmd)` splits on `IFS` | Quote: `"$(cmd)"` |
| Q3 | sh, bash | `for f in $(ls)` breaks on spaces and globs | `for f in ./*` with `[ -e "$f" ]` check |
| Q4 | bash | `[[ $a == $b ]]`: unquoted right side is a pattern | `[[ $a == "$b" ]]` for a literal compare |
| Q5 | bash, zsh | Quoted right side of `=~` matches literally | Store the regex in a variable, expand it unquoted |
| Q6 | all | Operand starts with `-` and is read as an option | `cmd -- "$arg"` |
| Q7 | sh, bash | `echo "$x"` changes `-n`, `-e` or backslashes | `printf '%s\n' "$x"` |
| Q8 | zsh | `echo` interprets escapes by default | `print -r -- "$x"` |
| Q9 | bash 5.2+ | `&` in `${v//pat/rep}` inserts the match | Quote it: `"&"` |

## Errors and exit status

| # | Dialects | Problem | Fix |
|---|---|---|---|
| E1 | all | `set -e` is ignored in `if`/`while` conditions, `&&`/`\|\|` lists, and functions called from them | Explicit `\|\| die` on important commands |
| E2 | bash, zsh | `local x=$(cmd)` hides the exit status of `cmd` | `local x; x=$(cmd)` |
| E3 | bash, zsh | `(( i++ ))` returns 1 when `i` is 0, which triggers `set -e` / `err_return` | `(( ++i ))` or `i=$(( i + 1 ))` |
| E4 | bash < 4.4, sh | Command substitutions do not inherit `set -e` | `out=$(cmd) \|\| exit`. bash 4.4+: `shopt -s inherit_errexit` |
| E5 | all | `cd dir` fails and the script continues in the wrong directory | `cd dir \|\| exit` |
| E6 | sh without pipefail | A failure early in a pipeline is ignored | `set -o pipefail` where supported, or split the pipeline |
| E7 | bash | `trap ... ERR` does not apply in functions | `set -E` |
| E8 | all | `export x=$(false)` succeeds | Assign first, then export |

## Arrays and variables

| # | Dialects | Problem | Fix |
|---|---|---|---|
| A1 | bash 3.2 | `"${arr[@]}"` on an empty array fails with `set -u` | `${arr[@]+"${arr[@]}"}` |
| A2 | zsh | Arrays start at 1. `$a[0]` is empty without an error. | Check every index when porting |
| A3 | bash | `$arr` is only the first element | `"${arr[@]}"` |
| A4 | zsh | `local path=...` empties `PATH` | Rename the variable |
| A5 | zsh | `n+=1` on an untyped variable appends text | `local -i n` or `(( n += 1 ))` |
| A6 | bash | Nameref name equals the caller's variable name | Prefix nameref names: `local -n _fn_out=$1` |
| A7 | bash, zsh | Variables set in `cmd \| while read` are lost (bash) | `done < <(cmd)` in bash. zsh keeps them. |
| A8 | zsh | Quotes in assoc subscripts can become part of the key | Use variable keys: `arr[$k]` |

## Globbing and files

| # | Dialects | Problem | Fix |
|---|---|---|---|
| G1 | sh, bash | Unmatched glob stays literal (`*.txt`) | Test with `[ -e "$f" ]`, or `nullglob` in bash |
| G2 | zsh | Unmatched glob is an error | `*(N)` |
| G3 | bash | Global `nullglob` makes `ls *.x` list the whole directory | Enable `nullglob` locally only |
| G4 | all | Temporary files with fixed names | `mktemp` plus a cleanup trap |
| G5 | all | `rm -rf "$dir/"*` with empty `$dir` deletes from `/` | `${dir:?}`: `rm -rf -- "${dir:?}/"*` |
| G6 | all | Parsing `ls` output | Globs or `find -exec` |

## Portability

| # | Dialects | Problem | Fix |
|---|---|---|---|
| P1 | sh | `#!/bin/sh` script uses bash features | Use POSIX forms, or change the shebang to bash with agreement |
| P2 | macOS | `bash script` finds Homebrew bash, `/bin/bash` is 3.2 | Test with `/bin/bash` explicitly |
| P3 | macOS | GNU options (`sed -i`, `date -d`, `stat -c`, `grep -P`) fail | See `bash-3.2.md` section 5 |
| P4 | Linux | `#!/usr/bin/env bash -e` passes `bash -e` as one argument | Put options in `set`. Or `env -S` where supported. |
| P5 | all | CRLF line endings from Windows editors | `\r` errors. Convert to LF. Add `.gitattributes` with `*.sh text eol=lf`. |
| P6 | all | `which` output and exit status differ | `command -v` |

## Security

| # | Dialects | Problem | Fix |
|---|---|---|---|
| S1 | all | `eval` on external input | Remove `eval`. Use arrays, `case`, or `printf -v` with validated names. |
| S2 | all | Secrets in arguments are visible in `ps` | Pass secrets by file descriptor, stdin or environment |
| S3 | all | Predictable temporary file names | `mktemp` |
| S4 | all | `curl ... \| sh` | Download, verify checksum or signature, then run |
| S5 | all | Relative tool names in privileged scripts | Set `PATH` explicitly at the top |
| S6 | all | World-readable files with sensitive data | `umask 077` before creating them |
