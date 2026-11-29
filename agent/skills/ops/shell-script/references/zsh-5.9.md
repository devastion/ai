# zsh 5.9 Standard (5.9.2)

## Target

- zsh 5.9.2 was released on 12.07.2026. 5.9.1 and 5.9.2 are maintenance releases.
  The language is the 5.9 language.
- Do not use features from the 5.10 development manual. Examples: PCRE2, and possibly
  named references (`typeset -n`). Test a feature with `zsh -fc '...'` before use.
- Use the release manual: https://zsh.sourceforge.io/Doc/Release/
- For startup files and ZDOTDIR, use the `zsh-config` skill.
- Use zsh for personal configuration, functions and personal tools. For scripts that run
  in CI, containers or on other machines, recommend POSIX sh or bash.

## 1. Script template

```zsh
#!/usr/bin/env -S zsh -f
# -f skips user startup files. env -S needs macOS or GNU coreutils 8.30+.

main() {
  emulate -L zsh
  setopt err_return no_unset pipe_fail warn_create_global extended_glob

  local -a opt_help opt_verbose opt_out
  zparseopts -D -E -F -- \
    h=opt_help -help=opt_help \
    v+=opt_verbose \
    o:=opt_out || { usage >&2; return 2 }

  if (( $#opt_help )); then
    usage
    return 0
  fi

  local out=${opt_out[-1]:-/dev/stdout}
  local -i verbosity=$#opt_verbose
  (( $# )) || { usage >&2; return 2 }

  local f
  for f in "$@"; do
    (( verbosity )) && print -ru2 -- "processing ${f:t}"
    print -r -- "${f:A}"
  done >| $out
}

usage() {
  print -r -- "usage: ${ZSH_SCRIPT:t} [-h] [-v]... [-o FILE] FILE..."
}

main "$@"
```

## 2. Functions

- Start every function in a script, plugin or library with `emulate -L zsh`. It resets user
  options such as `ksh_arrays` and `sh_word_split`. It also sets `local_options`, so a
  `setopt` inside the function stays local.
- Store reusable functions as files in a directory on `fpath`. The file name is the function
  name. The file holds only the body, without a `name() { }` wrapper. Load with `autoload -Uz name`.
- Return data in `REPLY` (scalar) or `reply` (array). `$(func)` starts a subshell.
- Use `return` in code that is sourced into an interactive shell. Do not use `exit`.

## 3. Variables

| Declaration | Type |
|---|---|
| `local -a` | Array |
| `local -A` | Associative array |
| `local -i` | Integer |
| `local -F` | Float |
| `local -U` | Array without duplicates |
| `local -r` | Read-only |
| `typeset -g` | Global, set from a function |
| `typeset -gA` | Global associative array, set from a function |

- Declare every function variable as local. `warn_create_global` reports a missing `local`.
- Never use these names: `path`, `fpath`, `cdpath`, `manpath`, `status`, `argv`, `options`,
  `commands`, `functions`, `aliases`, `parameters`, `pipestatus`. `local path=x` empties `PATH`.

## 4. Quoting

- zsh does not split or glob unquoted parameters. Quote anyway where an empty value must
  stay an argument.
- Expand arrays as `"${arr[@]}"`. This keeps empty elements.
- Leave a parameter unquoted only on purpose, for example to drop an empty optional argument.
- zsh splits an unquoted `$(cmd)` on `IFS`. Quote it when it must stay one word.

## 5. Tests and output

- Use `[[ ]]` for strings and files, `(( ))` for numbers. Never use `[ ]`: `[ a == b ]`
  fails because of `=word` expansion.
- Test without subprocesses: `(( ${+var} ))`, `(( ${+assoc[$k]} ))`,
  `(( $+commands[git] ))`, `(( $+functions[name] ))`.
- Use `print -r -- "$x"`. Use `print -ru2 --` for stderr. zsh `echo` interprets escapes.
- `(( expr ))` returns 1 when the result is 0. Use `(( ++n ))`, not `(( n++ ))`, with `err_return`.
- `n+=1` on an untyped variable appends text. Declare `local -i n`.

## 6. Differences from bash and POSIX sh

| Behaviour | bash / POSIX sh | zsh | zsh override |
|---|---|---|---|
| Unquoted `$var` with spaces | Split | Not split | `${=var}` |
| Unquoted `$var` with `*` | Globbed | Not globbed | `${~var}` |
| Array index base | 0 | 1 | Do not set `ksh_arrays` |
| `${arr[0]}` | First element | Empty, no error | — |
| `$arr` | First element | All elements | — |
| Glob without match | Kept as text | Error | `*(N)` |
| `echo 'a\nb'` | Literal (bash) | Newline | `print -r --` |
| `cmd \| read x` | `x` lost | `x` set | — |
| `$0` in a function | Script name | Function name | `$ZSH_SCRIPT`, `${(%):-%x}` |
| `read -p prompt` | Prompt | Reads from a coprocess | `read 'var?Prompt: '` |
| `read -a arr` | Array | Invalid | `read -A arr` |
| `{1..$n}` | Not expanded | Expanded | — |
| Floating-point arithmetic | None | Supported | `zmodload zsh/mathfunc` |

### bash to zsh

| bash | zsh |
|---|---|
| `${var,,}` / `${var^^}` | `${var:l}` / `${var:u}` |
| `${!name}` | `${(P)name}` |
| `${!assoc[@]}` | `${(k)assoc}` |
| `mapfile -t a < <(cmd)` | `a=("${(@f)$(cmd)}")` |
| `IFS=, read -ra a <<< "$s"` | `a=("${(@s:,:)s}")` |
| Join with commas | `${(j:,:)a}` |
| `basename` / `dirname` | `${f:t}` / `${f:h}` |
| `realpath` | `${f:A}` |
| `$BASH_SOURCE` | `${(%):-%x}` |
| `$PIPESTATUS` | `$pipestatus` |
| `BASH_REMATCH` | `$MATCH`, `$match` |
| `shopt -s nullglob` | `*(N)` |
| `find . -type f -mtime -1` | `**/*(.m-1)` |
| `command -v git` | `(( $+commands[git] ))` |
| `trap ... ERR` | `TRAPZERR() { ... }` |
| `getopts` | `zparseopts` |
| Source a bash file | `emulate sh -c 'source file.sh'` |

## 7. Idioms

### Expansion flags

| Flag | Effect |
|---|---|
| `(U)` `(L)` `(C)` | Uppercase, lowercase, capitalize |
| `(s:x:)` `(j:x:)` | Split on `x`, join with `x` |
| `(f)` `(F)` | Split on newlines, join with newlines |
| `(o)` `(O)` `(on)` | Sort ascending, descending, numerically |
| `(u)` | Remove duplicates |
| `(k)` `(v)` `(kv)` | Keys, values, pairs |
| `(q)` `(qq)` `(Q)` | Quote for `eval`, single-quote, remove quotes |
| `(z)` | Split like shell words |
| `(P)` | Indirect reference |
| `(%)` | Prompt expansion |
| `(l:10::0:)` | Left-pad to 10 characters with `0` |
| `(M)` with `${a:#pat}` | Keep matching elements. Without `(M)`, remove them. |

### Modifiers

`:t` tail, `:h` head, `:r` without extension, `:e` extension, `:a` absolute,
`:A` absolute with symlinks resolved, `:l` lowercase, `:u` uppercase.
Nest expansions: `${${file:t}%.tar.gz}`.

### Glob qualifiers

| Qualifier | Selects |
|---|---|
| `(.)` `(/)` `(@)` | Plain files, directories, symlinks |
| `(D)` | Include dotfiles |
| `(N)` | Empty result instead of an error |
| `(om)` `(oL)` | Sort by modification time, by size |
| `([1,5])` | First 5 matches |
| `(.m-1)` | Files modified less than 1 day ago |
| `(:t)` | Apply a modifier to each match |
| `(e:'[[ -x $REPLY ]]':)` | Arbitrary test |

Patterns with `#`, `~` and `^` need `setopt extended_glob`.
Glob qualifiers do not expand inside `[[ ]]`. Assign to an array first.

### Arrays

- Negative index `$a[-1]`, slice `$a[2,4]`, length `$#a`.
- Delete an element: `a[2]=()`. Delete a key: `unset "assoc[$k]"`.
- Tied arrays: `path`/`PATH`, `fpath`/`FPATH`. Define your own with `typeset -T`.

### Associative array keys

- Assoc subscripts get no arithmetic expansion. `arr[a-sd]` is the key `a-sd`.
- Quotes inside `[...]` can become part of the key. Do not quote keys.
- Use a variable for keys with special characters: `arr[$k]`. This also survives `shfmt`.
- Assign with list syntax: `arr+=('key with spaces' value)`.

### Cleanup

```zsh
{
  do_work
} always {
  rm -f -- $tmp
}
```

### Scope in sourced files

```zsh
() {
  local helper=value
} "$@"
```

### Modules

| Module | Provides |
|---|---|
| `zsh/datetime` | `$EPOCHREALTIME`, `strftime` |
| `zsh/stat` | `zstat` (`zmodload -F zsh/stat b:zstat`) |
| `zsh/zutil` | `zparseopts`, `zstyle` |
| `zsh/parameter` | `$commands`, `$functions`, `$options`, `$aliases` |
| `zsh/mathfunc` | `sqrt`, `floor` and other math functions |

## 8. Style

- Indent with 2 spaces. Put `then` and `do` on the line of `if`, `for`, `while`.
- Prefix private helpers: `_myplugin_helper` or `.myplugin.helper`.
- Write options in lowercase with underscores: `setopt extended_glob`.
- Do not use short loop forms (`for x in a b; print $x`) in shared code.
- Comment every expansion with more than two nested levels.
- Prefer expansion flags and glob qualifiers to `sed`, `cut`, `awk` and `find` subprocesses.

## 9. Gotchas

1. `local path=...` empties `PATH` inside the function.
2. `=word` at the start of a word expands to a command path: `echo =ls`.
3. `rm *.tmp` with no matches is an error. Use `rm -f -- *.tmp(N)`.
4. Scripts read `.zshenv`. Use `#!/usr/bin/env -S zsh -f` for reproducible scripts.
5. Code sourced inside a function runs in the function scope. A plain `typeset` in that
   code creates a local variable.
6. `setopt` lines in `.zshrc` do not apply to scripts.
7. History expansion (`!`) applies only in interactive shells.

## 10. Checks

- `zsh -n file.zsh` for syntax.
- `shellcheck` does not support zsh.
- `shfmt -ln zsh` (v3.13.0+) is incomplete. Review every diff. It changes `arr[a-b]` to
  `arr[a - b]`. Use variable keys (section 7).
