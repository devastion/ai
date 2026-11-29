# zsh Plugins

## 1. Recommendation

- Do not use a framework (Oh My Zsh, Prezto). They load much code the user does not use.
- Keep 3 to 5 plugins:

| Plugin | Purpose | Load position |
|---|---|---|
| `zsh-users/zsh-completions` | Extra completion functions | `fpath`, before `compinit` |
| `Aloxaf/fzf-tab` | fzf for completion menus | After `compinit`, before widget plugins |
| `zsh-users/zsh-autosuggestions` | History suggestions | After `fzf-tab` |
| `zsh-users/zsh-syntax-highlighting` or `zdharma-continuum/fast-syntax-highlighting` | Command highlighting | Last |

- Prefer external tools to plugins: fzf, zoxide, atuin, mise or direnv. Each needs one
  cached init line (`performance.md` section 3).
- To use one Oh My Zsh plugin, load only that file through the loader. Do not install the framework.

## 2. Loaders

| Option | Use when | Notes |
|---|---|---|
| Nix / home-manager | The user manages dotfiles with Nix | Pinned and reproducible. See `nix-home-manager.md`. |
| antidote | The user wants a manager with static load output | Home-manager option: `programs.zsh.antidote.enable` |
| DIY clone and source | Fewer than 5 plugins | See github.com/mattmc3/zsh_unplugged |
| zinit | Only when its turbo mode is required | Complex syntax. The original repository was deleted in 2021. A community fork continues it. |

Manager overhead is small. Choose by maintenance and security, not speed.

## 3. Security

- Pin every plugin to a commit or tag. Unpinned plugins pull the latest code on update.
- Review the diff before updating a pinned plugin.
- Never run installer scripts with `curl ... | sh`. Clone and review instead.

## 4. DIY loader

```zsh
# conf.d/90-plugins.zsh
() {
  local plugdir=$XDG_DATA_HOME/zsh/plugins
  local -A pins=(
    zsh-users/zsh-autosuggestions        '<commit-sha>'
    zsh-users/zsh-syntax-highlighting    '<commit-sha>'
  )
  local repo dir
  for repo in ${(k)pins}; do
    dir=$plugdir/${repo:t}
    if [[ ! -d $dir ]]; then
      git clone -q -- https://github.com/$repo $dir || continue
      git -C $dir checkout -q ${pins[$repo]} || continue
    fi
  done
  # Explicit order: syntax highlighting last.
  source $plugdir/zsh-autosuggestions/zsh-autosuggestions.zsh
  source $plugdir/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh
}
```

Replace `<commit-sha>` with real commit hashes. Update by changing the hash, removing the
plugin directory, and starting a new shell.
