# POSIX sh Standard

## Target

- Baseline: the POSIX.1-2008 shell and utilities feature set.
- POSIX.1-2024 (Issue 8) features are allowed only after a check that every target shell
  supports them. Section 4 lists them.
- Target shells to keep in mind:

| Shell | Where |
|---|---|
| dash | Debian and Ubuntu `/bin/sh` |
| BusyBox ash | Alpine Linux, many containers, embedded systems |
| bash in POSIX mode | macOS `/bin/sh` by default. Check `ls -l /private/var/select/sh` on macOS. |
| ksh93, mksh | Some BSD and commercial systems |

- `bash --posix` is not a portability test. It accepts many bash features.
  Test with dash, and with `busybox sh` where available.

## 1. Script header

```sh
#!/bin/sh
set -eu
# pipefail is POSIX.1-2024. Enable it only where the shell supports it.
# shellcheck disable=SC3040
(set -o pipefail) 2>/dev/null && set -o pipefail
```

- Use `set -eu`. Section 6 lists the limits of `set -e`.
- Do not change `IFS` globally. Set it on the command that needs it: `IFS=: read -r a b`.

## 2. Features that POSIX sh does not have

Do not use these features. Use the replacement.

| Do not use | Use instead |
|---|---|
| Arrays, `arr=(a b)` | `set -- a b` and `"$@"`. Or a newline-separated string with `while read`. |
| `[[ ... ]]` | `[ ... ]` with every operand quoted. `case` for pattern matching. |
| `==` in `[ ]` | `=` |
| `[ a -a b ]`, `[ a -o b ]` | `[ a ] && [ b ]`, `[ a ] \|\| [ b ]` |
| `(( expr ))` as a command | `[ "$((expr))" -ne 0 ]`. Arithmetic expansion `$((...))` is POSIX. |
| `let`, `declare`, `typeset` | Plain assignment, `$((...))`, `readonly`, `export` |
| `function name { }` | `name() { }` |
| `source file` | `. ./file` (`.` searches `PATH` when the name has no slash) |
| `local` | Not POSIX. dash, BusyBox ash, bash and zsh support it. ksh93 does not. See section 5. |
| `echo -n`, `echo -e` | `printf` |
| `$'...'` quoting | `$(printf '\t')`. Allowed on POSIX.1-2024 targets only (section 4). |
| `<<<` here-strings | `printf '%s\n' "$x" \| cmd` or a here-document |
| `<(cmd)`, `>(cmd)` | Temporary file or named pipe (`mkfifo`) |
| `{a,b}`, `{1..10}` | Explicit words, or a `while` loop with a counter |
| `${var:off:len}` | `cut`, `expr`, or `${var#...}` / `${var%...}` |
| `${var/pat/rep}` | `sed`, or a `case` loop |
| `${var^^}`, `${var,,}` | `tr '[:lower:]' '[:upper:]'` |
| `&>file`, `\|&` | `>file 2>&1`, `2>&1 \|` |
| `read -a`, `read -p`, `read -n` | `read -r var`, with `printf` for the prompt |
| `$RANDOM` | `awk 'BEGIN { srand(); print int(rand() * 32768) }'` |
| `select`, `pushd`, `popd` | Plain loops, `cd` with a saved `$PWD` |
| `trap ... ERR` | Explicit checks with `\|\| die` |
| `$BASH_SOURCE`, `$FUNCNAME` | Pass names explicitly |

## 3. Utilities

Many common options are not POSIX. Prefer the portable form.

| Avoid | Reason | Portable form |
|---|---|---|
| `which` | Not POSIX, output differs | `command -v name >/dev/null 2>&1` |
| `sed -i` | Not POSIX. GNU and BSD syntax differ. | Write to a temporary file, then `mv` |
| `grep -P`, `grep -o` | `-P` is GNU only. `-o` is not POSIX. | `grep -E`, `sed -n 's/.../\1/p'` |
| `date -d`, `date +%s` | GNU or BSD extensions | Avoid. If needed, document the platform. |
| `readlink -f` | Not in older macOS and not POSIX | `cd -P -- "$dir" && pwd -P` |
| `mktemp` | Not POSIX, but present on Linux, macOS, BSD and BusyBox | Allowed. Always pass a template: `mktemp "${TMPDIR:-/tmp}/name.XXXXXX"` |
| `seq` | Not POSIX | `while [ "$i" -le "$n" ]; do ...; i=$((i + 1)); done` |
| `stat` | Options differ between GNU and BSD | `ls -ld` with care, or `find -newer`, or document the platform |
| `head -c`, `tail -r` | Not POSIX | `dd`, `awk`, `sed -n '1!G;h;$p'` |
| `find -print0`, `xargs -0` | POSIX.1-2024 only | `find ... -exec cmd {} +` |
| `getopt` (external) | GNU and BSD versions differ | `getopts` (built in, short options only) |

## 4. POSIX.1-2024 (Issue 8) features

Use these features only after a check that every target shell and utility supports them.
dash, BusyBox and older systems can lack some of them.

| Feature | Fallback for POSIX.1-2008 |
|---|---|
| `set -o pipefail` | The guarded form in section 1, or check each command |
| `$'...'` quoting | `$(printf '...')` |
| `read -d delim` | `while read` per line |
| `sed -E` | `sed` with basic regular expressions |
| `find -print0`, `xargs -0` | `find ... -exec ... {} +` |
| `readlink`, `realpath` utilities | `cd -P` and `pwd -P` |
| `timeout` utility | Background job plus `kill` |

Verify any other Issue 8 feature against https://pubs.opengroup.org/onlinepubs/9799919799/
before using it.

## 5. Idioms

### Function variables without `local`

Use one of these patterns when ksh93 or strict POSIX is a target:

```sh
# Subshell body: all variables are local, but the function cannot change the caller's state.
to_upper() (
  value=$1
  printf '%s\n' "$value" | tr '[:lower:]' '[:upper:]'
)

# Prefixed names: the function can set results, names do not clash.
parse_line() {
  _pl_key=${1%%=*}
  _pl_value=${1#*=}
}
```

When the targets are only dash, BusyBox ash, bash and zsh, `local` is acceptable.
State that assumption in a comment at the top of the script.

### Arrays with the positional parameters

```sh
set --                       # empty list
for f in ./*.txt; do
  [ -e "$f" ] || continue    # an unmatched glob stays literal
  set -- "$@" "$f"
done
printf '%s\n' "$@"
```

### Line loop

```sh
while IFS= read -r line || [ -n "$line" ]; do
  printf '%s\n' "$line"
done <"$file"
```

The `|| [ -n "$line" ]` part processes a last line that has no newline.

### Pattern matching

```sh
case $input in
  *[!0-9]* | '') die "not a number: $input" ;;
  *) : ;;
esac
```

### Cleanup trap

```sh
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/myscript.XXXXXX")
cleanup() { rm -rf -- "$tmpdir"; }
trap cleanup EXIT
# Some shells do not run the EXIT trap when a signal kills them. Convert signals to exit.
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
```

### Die helper

```sh
die() {
  printf '%s: %s\n' "${0##*/}" "$*" >&2
  exit 1
}
```

### Option parsing

```sh
verbose=0
output=
while getopts 'hvo:' opt; do
  case $opt in
    h) usage; exit 0 ;;
    v) verbose=$((verbose + 1)) ;;
    o) output=$OPTARG ;;
    *) usage >&2; exit 2 ;;
  esac
done
shift $((OPTIND - 1))
```

### Script directory

```sh
script_dir=$(cd -P -- "$(dirname -- "$0")" && pwd -P) || exit
```

## 6. `set -e` limits

`set -e` does not stop the script in these cases:

- The command is part of an `if`, `while` or `until` condition.
- The command is on the left side of `&&` or `||`.
- The command is inside a function that is called from one of the above contexts.
- The command is not the last command of a pipeline (without `pipefail`).
- The command substitution is part of an assignment with another command:
  `export x="$(false)"` does not fail.

Check important commands explicitly: `cmd || die "cmd failed"`.

## 7. Testing

- Run `dash -n script.sh` for a syntax check.
- Run `shellcheck -s sh script.sh`. It reports bash features in sh scripts.
- Run the script under dash and, where possible, under `busybox sh`.
- Run `checkbashisms script.sh` when the `devscripts` package is installed.
