# bash 5.3 Standard (modern bash)

## Target

- bash 5.3 was released on 05.07.2025. Distributions adopt it slowly.
- Default baseline: bash 5.0. Use features from 5.1, 5.2 or 5.3 only when the project
  guarantees that version. Guard them with a version check (section 2).
- If macOS `/bin/bash` is a target, follow `bash-3.2.md` instead. Use this file for
  shared style rules.

## 1. Script header

```bash
#!/usr/bin/env bash
set -Eeuo pipefail
shopt -s inherit_errexit   # bash 4.4+: command substitutions inherit set -e
```

- `-E` makes the `ERR` trap apply inside functions and subshells.
- `-u` fails on unset variables. Use `${var-}` or `${var:-default}` for optional values.
- `pipefail` makes a pipeline fail when any command in it fails.
- Enable `nullglob`, `failglob` or `globstar` only where they are needed, then disable them.
  A global `nullglob` makes `ls *.x` list the current directory when nothing matches.

### Error trap with location

```bash
on_err() {
  local status=$?
  printf '%s: line %s: %s: exit %s\n' \
    "${0##*/}" "${BASH_LINENO[0]}" "${BASH_COMMAND}" "$status" >&2
}
trap on_err ERR
```

## 2. Version guard

```bash
require_bash() {
  local major=$1 minor=$2
  if (( BASH_VERSINFO[0] < major ||
        (BASH_VERSINFO[0] == major && BASH_VERSINFO[1] < minor) )); then
    printf '%s: needs bash %s.%s or later, found %s\n' \
      "${0##*/}" "$major" "$minor" "$BASH_VERSION" >&2
    exit 1
  fi
}
require_bash 5 3
```

## 3. Variables

- Declare function variables with `local`. Declare and assign in two steps when the value
  comes from a command. The combined form hides the exit status:

```bash
local out
out=$(cmd)            # set -e and $? see the failure of cmd
# local out=$(cmd)    # wrong: $? is the status of local, which is 0
```

- Declare types: `local -i` (integer), `local -a` (indexed array), `local -A` (associative
  array), `local -r` / `readonly` (constant), `declare -g` (global from a function, 4.2+).
- Use `local -` (4.4+) to make `set` option changes local to a function.
- Use namerefs (`local -n ref=$1`, 4.3+) for output parameters. The nameref name must not
  match the name the caller passes. Use a prefix: `local -n _myfn_out=$1`.
- Use `printf -v var '%s' "$value"` to assign without a subshell.

## 4. Arrays

```bash
local -a files=()
local -A count=()

mapfile -t lines < <(cmd)          # read lines into an array (4.0+)
files+=("$path")                   # append
printf '%s\n' "${files[@]}"        # all elements, one per line
(( ${#files[@]} )) || die 'no files'
last=${files[-1]}                  # negative index (4.3+)

count[$key]=$(( ${count[$key]-0} + 1 ))
for key in "${!count[@]}"; do      # keys
  printf '%s=%s\n' "$key" "${count[$key]}"
done
[[ -v count[$key] ]] && printf 'exists\n'   # key test (4.3+ for array elements)
```

- Always expand arrays as `"${arr[@]}"`.
- Quote associative array keys that contain special characters: `count["a b"]`.
- `${arr[*]}` joins with the first character of `IFS`. Use it only for display.

## 5. Tests and arithmetic

- Use `[[ ... ]]` for strings and files. The right side of `==` is a pattern unless quoted.
- Store regular expressions in a variable and do not quote it on the right side of `=~`.
  A quoted right side matches literally.

```bash
local re='^([0-9]+)\.([0-9]+)$'
if [[ $version =~ $re ]]; then
  major=${BASH_REMATCH[1]}
fi
```

- Use `(( ... ))` for arithmetic tests and updates.
- `(( expr ))` returns status 1 when the result is 0. With `set -e`, `(( i++ ))` stops the
  script when `i` is 0. Use `(( ++i ))` or `i=$(( i + 1 ))`.

## 6. Strings

| Task | Form |
|---|---|
| Lowercase, uppercase | `${var,,}`, `${var^^}` (4.0+) |
| Replace all | `${var//old/new}` |
| Substring | `${var:offset:length}`. Negative length (4.2+): `${var:0:-1}` |
| Quote for reuse | `${var@Q}` (4.4+), or `printf '%q'` |
| Default value | `${var:-default}` |
| Required value | `${var:?message}` |
| Remove prefix, suffix | `${var#prefix}`, `${var%suffix}` |

In bash 5.2+, `&` in the replacement of `${var//pat/rep}` inserts the match
(`patsub_replacement`). Quote a literal `&`: `${var//x/"&"}`.

## 7. Features by version

| Feature | Version |
|---|---|
| Associative arrays, `mapfile`, `${var,,}`, `globstar`, `\|&`, `&>>`, `;&`, `;;&`, `coproc`, `$BASHPID` | 4.0 |
| `{fd}>file` (automatic file descriptor) | 4.1 |
| `declare -g`, `lastpipe`, `printf '%(fmt)T'`, `test -v`, negative length in substrings | 4.2 |
| Namerefs (`declare -n`), `wait -n`, negative indexes in assignments | 4.3 |
| `${var@Q}` and other `@` operators, `local -`, `inherit_errexit` | 4.4 |
| `$EPOCHSECONDS`, `$EPOCHREALTIME`, `wait -f`, `BASH_ARGV0`, `localvar_inherit` | 5.0 |
| `$SRANDOM`, `wait -p`, `${var@U}` | 5.1 |
| `patsub_replacement` (`&` in replacements) | 5.2 |

## 8. bash 5.3 features

Use these only with a `require_bash 5 3` guard.

| Feature | Use |
|---|---|
| `${ cmd; }` | Command substitution without a fork. The command runs in the current shell. |
| `${\| cmd; }` | Runs `cmd` in the current shell. The value of `REPLY` replaces the expansion. |
| `GLOBSORT` | Sorts glob results by name, size, blocks, mtime, atime, ctime, numeric, or none. |
| `compgen -V var` | Stores completions in an array variable instead of printing them. |
| `read -E` | `read` with readline and programmable completion. |
| `source -p path file` | Searches `path` instead of `$PATH`. |
| `BASH_MONOSECONDS` | Monotonic clock value, for durations. |
| `BASH_TRAPSIG` | Signal number of the trap that runs. |
| `trap -P SIG` | Prints the trap action of each signal. |
| `shopt -s array_expand_once` | Replaces `assoc_expand_once`. |
| `shopt -s bash_source_fullpath` | Full path names in `BASH_SOURCE`. |
| `TIMEFORMAT` precision | Up to 6 digits. |
| `fltexpr` loadable builtin | Floating-point arithmetic (needs `enable -f`). |

Rules for `${ cmd; }` and `${| cmd; }`:

- Put a space or newline after `{`. End the command with `;` or a newline before `}`.
- The command changes the current shell: variable assignments, `cd`, `set`, and `exit`
  apply to the script. `exit` inside the substitution ends the script.
- Trailing newlines are removed, as with `$(...)`.
- Use the form for hot paths (loops, prompt code). Keep `$(...)` where isolation matters.

```bash
require_bash 5 3
branch=${ git rev-parse --abbrev-ref HEAD; }
dir_name=${| REPLY=${PWD##*/}; }
```

Behaviour changes in 5.3 to check when upgrading:

- `test` with a parenthesized subexpression and more than four arguments is parsed
  differently. Use `[[ ]]` to avoid the ambiguity.
- A regular expression in `[[ =~ ]]` that fails to compile now prints an error.

## 9. Option parsing

- Use `getopts` for short options.
- For long options, use a `while (( $# ))` loop with `case`:

```bash
parse_args() {
  args=()
  while (( $# )); do
    case $1 in
      -h|--help) usage; exit 0 ;;
      -v|--verbose) (( ++verbose )) ;;
      -o|--output)
        [[ $# -ge 2 ]] || die "$1 needs a value"
        output=$2; shift ;;
      --output=*) output=${1#*=} ;;
      --) shift; args+=("$@"); break ;;
      -*) usage >&2; exit 2 ;;
      *) args+=("$1") ;;   # options and operands can be mixed
    esac
    shift
  done
}
```

## 10. Style

- Use `[[ ]]` and `(( ))`. Do not use `[ ]`, `test`, `let` or `expr`.
- Use `printf`. Do not use `echo` for data.
- Read with `read -r`. Set `IFS=` on the command for raw lines: `while IFS= read -r line`.
- Feed loops with process substitution (`done < <(cmd)`) when the loop must change variables.
  A pipeline runs the loop in a subshell.
- Run `shopt -s lastpipe` only in scripts. It works only when job control is off.
- Use `command -v` to test for commands. Do not use `which` or `type -p` in scripts.
- Library files: no shebang requirement, no top-level side effects, a name prefix for every function.
