# bash 3.2 Standard (macOS `/bin/bash`)

## Target

- macOS ships `/bin/bash` version 3.2.57. It is the last release under GPLv2. Apple does not
  update it. The default login shell on macOS is zsh.
- Write bash 3.2 code when the script must run on a stock Mac without Homebrew bash.
- Alternative: require a newer bash. Use `#!/usr/bin/env bash` and the `require_bash` guard
  from `bash-5.3.md`. Print an install hint (`brew install bash`) in the error message.
  Choose this only when the user agrees.
- Shared style rules come from `bash-5.3.md`. This file lists the differences.

## 1. Script header

```bash
#!/bin/bash
set -euo pipefail
```

- `set -E` and the `ERR` trap exist in bash 3.2.
- `shopt -s inherit_errexit` does not exist (4.4). Add `|| exit` to important command
  substitutions: `out=$(cmd) || exit`.

## 2. Missing features and replacements

Version numbers come from the bash NEWS file and the BashFAQ/061 table.

| Feature (version) | bash 3.2 replacement |
|---|---|
| Associative arrays, `declare -A` (4.0) | Two indexed arrays (keys, values) with a lookup loop. Or `case` in a function. Or dynamic names with `printf -v "map_$key"` when keys are identifiers. |
| `mapfile` / `readarray` (4.0) | `while IFS= read -r line; do arr+=("$line"); done < <(cmd)` |
| `${var,,}`, `${var^^}` (4.0) | `$(printf '%s' "$var" \| tr '[:upper:]' '[:lower:]')` |
| `shopt -s globstar` (4.0) | `find` |
| `\|&` (4.0) | `2>&1 \|` |
| `&>>` (4.0) | `>>file 2>&1` |
| `;&`, `;;&` in `case` (4.0) | Separate `case` statements, or a shared function |
| `coproc` (4.0) | Named pipe (`mkfifo`) |
| `$BASHPID` (4.0) | `$$` is the main shell PID. Avoid code that needs the subshell PID. |
| `read -i` (4.0), `read -N` (4.1) | No direct replacement. `read -n` exists. |
| Fractional `read -t` (4.0) | Whole seconds only |
| `{fd}>file` (4.1) | Fixed descriptors 3 to 9: `exec 3>file` |
| `declare -g` (4.2) | Assign without `local` inside the function. Variables are global by default. |
| `shopt -s lastpipe` (4.2) | `while ...; done < <(cmd)` |
| `printf '%(fmt)T'` (4.2) | `date +fmt` |
| `test -v` / `[[ -v var ]]` (4.2) | `[[ -n ${var+x} ]]` |
| Negative substring length `${v:0:-1}` (4.2) | `${v:0:${#v}-1}` |
| Negative index `${arr[-1]}` (4.2, assignment 4.3) | `${arr[${#arr[@]}-1]}` |
| Namerefs `declare -n` (4.3) | `printf -v "$name" '%s' "$value"` to write. `${!name}` to read. Validate `name` first. |
| `wait -n` (4.3) | Poll with `kill -0 "$pid"` in a loop |
| `${var@Q}` (4.4) | `printf '%q' "$var"` |
| `local -` (4.4) | `local saved; saved=$(set +o)` then `eval "$saved"` at the end |
| `$EPOCHSECONDS` (5.0) | `date +%s` |
| `$EPOCHREALTIME` (5.0) | No shell equivalent. Use `perl` or `python3` if precision matters. |
| `$SRANDOM` (5.1) | `od -An -N4 -tu4 /dev/urandom` |

## 3. Features that do work in bash 3.2

- Indexed arrays, `arr+=(x)` (3.1), slices `${arr[@]:1:2}`, `${#arr[@]}`, `${!arr[@]}`.
- `[[ ]]`, `=~` with `BASH_REMATCH` (3.0), `(( ))`, `$(( ))`.
- `printf -v` (3.1), `printf '%q'`, `$'...'` quoting.
- `${var//pat/rep}`, `${var:off:len}` with a positive length, `${!prefix@}`, `${!name}`.
- `local`, `declare -i`, `declare -r`, `readonly`, `export -f`.
- `set -o pipefail`, `shopt -s nocasematch` (3.1), `shopt -s nullglob`, `shopt -s extglob`.
- `read -r`, `read -a`, `read -d`, `read -n`, `read -p`, `read -s`, `read -t` (whole seconds).
- `FUNCNAME`, `BASH_SOURCE`, `BASH_LINENO`, `caller`, `trap ... ERR`, `trap ... RETURN`.
- Process substitution `<(cmd)`, here-strings `<<<`.

## 4. Traps in bash 3.2

| Trap | Effect | Fix |
|---|---|---|
| `"${arr[@]}"` on an empty array with `set -u` | "unbound variable" error. bash 4.4 changed this. | `${arr[@]+"${arr[@]}"}` |
| Quoted regex on the right of `=~` | Matches literally (since 3.2) | Store the regex in a variable and leave it unquoted |
| `declare -A` | "invalid option" error | See section 2 |
| `local x=$(cmd)` | Hides the exit status | `local x; x=$(cmd)` |
| Command substitution and `set -e` | The substitution does not inherit `set -e` | `out=$(cmd) \|\| exit` |
| `${!arr[@]}` on a sparse array | Correct, but code often assumes 0..n-1 | Iterate over `"${!arr[@]}"` |

## 5. macOS utilities (BSD, not GNU)

| GNU form | macOS form or portable form |
|---|---|
| `sed -i 's/a/b/' f` | `sed -i '' 's/a/b/' f`. Portable: temporary file plus `mv`. |
| `date -d '2026-01-01' +%s` | `date -j -f '%Y-%m-%d' '2026-01-01' +%s` |
| `stat -c %s f` | `stat -f %z f`. Portable: `wc -c < f` |
| `grep -P` | Not available. Use `grep -E` or `perl`. |
| `readlink -f` | Missing on older macOS. Use `cd -P -- "$dir" && pwd -P`. |
| `getopt --long` | BSD `getopt` has no long options. Use `getopts` or a `case` loop. |
| `xargs -d '\n'` | Not available. Use `tr '\n' '\0' \| xargs -0`. |
| `find -printf` | Not available. Use `-exec stat ...` or a `while read` loop. |

Detect GNU tools when the script needs them:

```bash
if sed --version >/dev/null 2>&1; then sed_inplace=(sed -i); else sed_inplace=(sed -i ''); fi
"${sed_inplace[@]}" 's/a/b/' "$file"
```

## 6. Associative array replacement example

```bash
# keys and values in parallel arrays
map_keys=()
map_values=()

map_set() {
  local key=$1 value=$2 i
  for i in "${!map_keys[@]}"; do
    if [[ ${map_keys[$i]} == "$key" ]]; then
      map_values[$i]=$value
      return 0
    fi
  done
  map_keys+=("$key")
  map_values+=("$value")
}

map_get() {
  local key=$1 i
  for i in "${!map_keys[@]}"; do
    if [[ ${map_keys[$i]} == "$key" ]]; then
      printf '%s\n' "${map_values[$i]}"
      return 0
    fi
  done
  return 1
}
```

Lookups are linear. Use this for small maps only. For large data, use `awk` or another language.

## 7. Testing

- Test on a real Mac with `/bin/bash script`, not `bash script` (which can find Homebrew bash).
- In containers: the official Docker image `bash` provides old versions by tag, for example
  `docker run --rm -v "$PWD":/w -w /w bash:3.2 bash script.sh`. Verify the tag exists before use.
- `shellcheck` does not check the bash version. It does not report bash 4 features in 3.2 code.
  Review against section 2 manually.
