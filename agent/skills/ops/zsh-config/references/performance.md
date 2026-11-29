# zsh Startup Performance

## 1. Measure first

| Question | Tool |
|---|---|
| How slow does the shell feel? Did a change help? | `zsh-bench` (github.com/romkatv/zsh-bench) |
| Which function is slow? | `zprof` |
| Which line is slow, including top-level code? | `xtrace` with timestamps |

- Do not report `time zsh -i -c exit` as latency. It measures only that command.
  Use it, or `hyperfine`, only for rough before/after comparisons.
- `zsh-bench` must find the hostname or the last part of the current directory in the prompt.
- `zprof` measures functions only. Top-level code in sourced files is not attributed.
  Run `zprof` interactively after some use to see prompt hooks and widgets.
- The `profile` focus of this skill runs zprof and xtrace without editing the user's files (`references/profile.md`).

## 2. One `compinit`, audit once per day

`conf.d/30-completion.zsh`:

```zsh
() {
  autoload -Uz compinit
  local zdump=$XDG_CACHE_HOME/zsh/zcompdump-$ZSH_VERSION
  # Glob qualifiers do not expand inside [[ ]], so use an array.
  local -a stale=( $zdump(N.mh+24) )
  if [[ ! -e $zdump || -n $stale ]]; then
    compinit -d $zdump          # full run with security audit
  else
    compinit -C -d $zdump       # skip audit, dump is less than 24 hours old
  fi
  { [[ $zdump.zwc -nt $zdump ]] || zcompile $zdump } &!
}
```

Sources of extra `compinit` calls: frameworks (Oh My Zsh, Prezto), plugin managers,
home-manager `programs.zsh.enableCompletion`, nix-darwin `/etc/zshrc`, distribution
`/etc/zshrc` files. Search with `grep -n compinit` across all startup files.

## 3. Cache `eval "$(tool init zsh)"`

Each such line starts a process on every shell start. Cache the output.

`conf.d/60-tools.zsh`:

```zsh
zmodload -F zsh/stat b:zstat

# Sets REPLY to a cached copy of the output of "$@".
# The caller sources REPLY at top level. If the cache were sourced inside this
# function, a plain typeset in the init script would create a local variable.
_evalcache() {
  emulate -L zsh
  local bin=${commands[$1]-}
  [[ -n $bin ]] || return 1
  local dir=$XDG_CACHE_HOME/zsh/evalcache
  local cache=$dir/$1.zsh stamp=$dir/$1.stamp
  local -a mt
  zstat -A mt +mtime -- ${bin:A} || return 1
  local key="${bin:A} ${mt[1]} $*"
  if [[ ! -s $cache || ! -r $stamp || "$(<$stamp)" != "$key" ]]; then
    mkdir -p -- $dir
    "$@" >| $cache.tmp && mv -f -- $cache.tmp $cache \
      && print -r -- $key >| $stamp \
      || { rm -f -- $cache.tmp; return 1 }
  fi
  typeset -g REPLY=$cache
}

_evalcache zoxide init zsh && source $REPLY
_evalcache starship init zsh && source $REPLY
```

- The key uses the resolved binary path. Files in the Nix store have mtime 1970,
  so an mtime check alone never detects a Nix upgrade. The store path changes instead.
- Do not cache tools whose output depends on the current directory or environment.
- Delete `$XDG_CACHE_HOME/zsh/evalcache` after changing a tool's configuration.

## 4. Other rules

- Replace nvm, pyenv and conda with mise, or load them on first use. They often cost
  100 to 500 ms.
- Use an asynchronous prompt for git status in large repositories (powerlevel10k, pure).
  powerlevel10k has very limited support and receives no new features. Existing setups keep working.
- Avoid subprocesses at startup:

| Slow | Fast |
|---|---|
| `$(uname)` | `$OSTYPE` |
| `$(cat file)` | `$(<file)` |
| `command -v x >/dev/null` | `(( $+commands[x] ))` |
| `$(basename "$f")` | `${f:t}` |
| `mkdir -p dir` on every start | `[[ -d dir ]] \|\| mkdir -p dir` |

- Treat deferred loading (`zsh-defer`, zinit turbo) as a last resort. It reduces only
  the first-command lag and can break plugin order.
- `zcompile` large plugin files and the completion dump.
- Remove plugins, aliases and functions that the user does not use.
