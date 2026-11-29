# Dialect Feature Matrix

Legend: **yes** = available, **no** = not available, **Issue 8** = POSIX.1-2024 only,
a version number = minimum version.

## Syntax

| Feature | POSIX sh | bash 3.2 | bash 5.3 | zsh 5.9 |
|---|---|---|---|---|
| Indexed arrays | no (use `set --`) | yes (0-based) | yes (0-based) | yes (1-based) |
| Associative arrays | no | no | 4.0 | yes |
| `[[ ]]` | no | yes | yes | yes |
| `(( ))` command | no | yes | yes | yes |
| `$(( ))` arithmetic | yes | yes | yes | yes |
| Floating-point arithmetic | no | no | no (`fltexpr` loadable in 5.3) | yes |
| `local` | no (dash/ash: yes) | yes | yes | yes |
| `function name {}` | no | yes | yes | yes |
| `$'...'` | Issue 8 | yes | yes | yes |
| `<(cmd)` | no | yes | yes | yes |
| `<<<` | no | yes | yes | yes |
| `{a,b}` | no | yes | yes | yes |
| `{1..n}` with variable `n` | no | no | no | yes |
| `${v:off:len}` | no | yes | yes | yes |
| Negative length `${v:0:-1}` | no | no | 4.2 | yes |
| `${v//a/b}` | no | yes | yes | yes |
| Case conversion | no | no | `${v,,}` 4.0 | `${v:l}` |
| Regex match | no (`expr`, `grep`) | `=~` | `=~` | `=~` (`$MATCH`) |
| Indirect read | no | `${!name}` | `${!name}` | `${(P)name}` |
| Nameref | no | no | 4.3 | no in 5.9 (verify) |
| `printf -v` | no | 3.1 | yes | yes (`print -v` also) |
| Non-forking command substitution | no | no | `${ cmd; }` 5.3 | no in 5.9 |
| `case` fall-through `;&` | verify (Issue 8) | no | 4.0 | yes |

## Input and output

| Feature | POSIX sh | bash 3.2 | bash 5.3 | zsh 5.9 |
|---|---|---|---|---|
| `read -r` | yes | yes | yes | yes |
| `read -d delim` | Issue 8 | yes | yes | yes |
| Read into array | no | `read -a` | `read -a` | `read -A` |
| Lines into array | no | `while read` loop | `mapfile -t` 4.0 | `${(f)"$(cmd)"}` |
| `echo` escapes | varies | no (default) | no (default) | yes (default) |
| `print` | no | no | no | yes |
| `&>file` | no | yes | yes | yes |
| `\|&` | no | no | 4.0 | yes |
| Automatic fd `{fd}>` | no | no | 4.1 | yes |

## Error handling

| Feature | POSIX sh | bash 3.2 | bash 5.3 | zsh 5.9 |
|---|---|---|---|---|
| `set -e` | yes | yes | yes | yes (`err_exit`) |
| `set -u` | yes | yes | yes | yes (`no_unset`) |
| `pipefail` | Issue 8 | yes | yes | yes (`pipe_fail`) |
| ERR trap | no | yes | yes | `TRAPZERR` |
| Command substitution inherits `-e` | varies | no | `inherit_errexit` 4.4 | yes |
| Empty `"${arr[@]}"` with `-u` | n/a | error | ok (4.4+) | ok |
| `err_return` (return on error in functions) | no | no | no | yes |
| `always` block | no | no | no | yes |

## Pipelines and globbing

| Feature | POSIX sh | bash 3.2 | bash 5.3 | zsh 5.9 |
|---|---|---|---|---|
| Last pipeline command in current shell | varies | no | `lastpipe` 4.2 (no job control) | yes |
| Recursive glob `**` | no | no | `globstar` 4.0 | yes |
| Empty result for unmatched glob | no | `nullglob` | `nullglob` | `(N)` |
| Unmatched glob | literal | literal | literal | error |
| Glob sort control | no | no | `GLOBSORT` 5.3 | `(o...)` qualifiers |
| Glob file-type filters | no | no | no | `(.)`, `(/)`, ... |

## Variables

| Feature | POSIX sh | bash 3.2 | bash 5.3 | zsh 5.9 |
|---|---|---|---|---|
| `$RANDOM` | no | yes | yes | yes |
| Secure random | no | no | `$SRANDOM` 5.1 | no (`/dev/urandom`) |
| Epoch seconds | no | no | `$EPOCHSECONDS` 5.0 | `zsh/datetime` |
| Script path in function | no | `BASH_SOURCE` | `BASH_SOURCE` | `${(%):-%x}` |
| Pipeline statuses | no | `PIPESTATUS` | `PIPESTATUS` | `pipestatus` |
| Word splitting of `$var` | yes | yes | yes | no |
