# ZDOTDIR Layout

## 1. Bootstrap: `~/.zshenv`

```zsh
export XDG_CONFIG_HOME=${XDG_CONFIG_HOME:-$HOME/.config}
export XDG_CACHE_HOME=${XDG_CACHE_HOME:-$HOME/.cache}
export XDG_DATA_HOME=${XDG_DATA_HOME:-$HOME/.local/share}
export XDG_STATE_HOME=${XDG_STATE_HOME:-$HOME/.local/state}
export ZDOTDIR=$XDG_CONFIG_HOME/zsh
[[ -r $ZDOTDIR/.zshenv ]] && source $ZDOTDIR/.zshenv
```

Alternative: set `ZDOTDIR` in `/etc/zshenv` (nix-darwin can manage that file).

## 2. Directory tree

```text
~/.zshenv                       # bootstrap only
$XDG_CONFIG_HOME/zsh/           # = $ZDOTDIR, tracked in git
├── .zshenv                     # environment for all zsh processes
├── .zprofile                   # login: PATH
├── .zshrc                      # interactive: thin loader
├── conf.d/                     # sourced in lexical order
│   ├── 10-options.zsh
│   ├── 20-history.zsh
│   ├── 30-completion.zsh       # fpath additions, then compinit
│   ├── 40-keybinds.zsh
│   ├── 50-aliases.zsh
│   ├── 60-tools.zsh            # cached init: zoxide, starship, mise, fzf
│   └── 90-plugins.zsh          # fzf-tab, autosuggestions, syntax-highlighting LAST
├── functions/                  # autoloaded, one function per file
├── completions/                # _mytool completion functions
└── local.zsh                   # gitignored, per-machine overrides

$XDG_CACHE_HOME/zsh/            # zcompdump, evalcache, *.zwc
$XDG_STATE_HOME/zsh/history     # HISTFILE
$XDG_DATA_HOME/zsh/plugins/     # plugin clones (only without Nix)
```

## 3. `$ZDOTDIR/.zshenv`

```zsh
export EDITOR=nvim
export VISUAL=$EDITOR
export PAGER=less
export LESSHISTFILE=$XDG_STATE_HOME/less/history
export SHELL_SESSIONS_DISABLE=1   # macOS Terminal.app: no $ZDOTDIR/.zsh_sessions
```

## 4. `$ZDOTDIR/.zprofile`

```zsh
typeset -U path
path=(
  $HOME/.local/bin
  $path
)
```

## 5. `$ZDOTDIR/.zshrc`

```zsh
[[ -n $ZPROF ]] && zmodload zsh/zprof

typeset -U path fpath
fpath=($ZDOTDIR/functions $ZDOTDIR/completions $fpath)
autoload -Uz $ZDOTDIR/functions/*(N.:t)

# Create directories only when missing. This avoids a mkdir process on every start.
[[ -d $XDG_STATE_HOME/zsh ]] || mkdir -p $XDG_STATE_HOME/zsh
[[ -d $XDG_CACHE_HOME/zsh ]] || mkdir -p $XDG_CACHE_HOME/zsh

for f in $ZDOTDIR/conf.d/*.zsh(N); do
  source $f
done
unset f
[[ -r $ZDOTDIR/local.zsh ]] && source $ZDOTDIR/local.zsh

[[ -n $ZPROF ]] && zprof
```

## 6. `conf.d/20-history.zsh`

```zsh
HISTFILE=$XDG_STATE_HOME/zsh/history
HISTSIZE=100000
SAVEHIST=100000
setopt extended_history share_history hist_ignore_all_dups hist_ignore_space hist_reduce_blanks
```

## 7. Environment variables

| Variable | File | Notes |
|---|---|---|
| `XDG_CONFIG_HOME`, `XDG_CACHE_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME` | `~/.zshenv` | macOS does not set them. Some tools fall back to `~/Library` when they are not set. |
| `XDG_RUNTIME_DIR` | Do not set | Linux sets it at login. On macOS, never point it at a shared directory. |
| `ZDOTDIR` | `~/.zshenv` | Or `/etc/zshenv` |
| `EDITOR`, `VISUAL`, `PAGER`, `LESSHISTFILE` | `$ZDOTDIR/.zshenv` | Non-interactive programs need them |
| `SHELL_SESSIONS_DISABLE=1` | `$ZDOTDIR/.zshenv` | macOS Terminal.app only |
| `PATH` | `$ZDOTDIR/.zprofile` | After macOS `path_helper` |
| `HISTFILE`, `HISTSIZE`, `SAVEHIST` | `conf.d/20-history.zsh` | Shell variables. Do not export. |

## 8. Migration from a single `~/.zshrc`

1. Back up the current files: `cp -p ~/.zshenv ~/.zshrc ~/.zprofile <backup-dir>/` (only the files that exist).
2. Create `$XDG_CONFIG_HOME/zsh` and the bootstrap in `~/.zshenv`.
3. Move code into `conf.d/` files one group at a time. Run `zsh -i -c exit` after each group.
4. Move the history file to `$XDG_STATE_HOME/zsh/history` and set `HISTFILE`.
5. Remove the old files only after the user confirms that new terminals work.
