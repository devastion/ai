# zsh with Nix (home-manager, nix-darwin)

Read this file only when Nix manages the user's zsh configuration.

## 1. Rules

- Change the Nix configuration, not the generated files. Generated files are symlinks
  into `/nix/store` and are read-only.
- Check option names for the user's home-manager release before writing them.
  Run `man home-configuration.nix`, or search the options at
  https://nix-community.github.io/home-manager/options.xhtml. Option names change between releases.
- Apply the change with the user's normal command (for example `darwin-rebuild switch` or
  `home-manager switch`). Ask before running it. Offer a build-only dry run first
  (`darwin-rebuild build`, `home-manager build`).

## 2. Common home-manager options

| Option | Purpose |
|---|---|
| `programs.zsh.enable` | Generate zsh startup files |
| `programs.zsh.dotDir` | Move ZDOTDIR. The expected path format (relative or absolute) changed between releases. Check the documentation. |
| `programs.zsh.history.path` | Set `HISTFILE` |
| `programs.zsh.enableCompletion` | Add a `compinit` call |
| `programs.zsh.completionInit` | Replace the generated `compinit` line. Use the daily-audit form from `performance.md`. |
| `programs.zsh.antidote.enable` | Use antidote as the plugin loader |
| `programs.zsh.plugins` | Plugins from Nix packages or pinned sources |
| `home.sessionVariables` | Variables written to `hm-session-vars.sh`, sourced from `.zshenv` |
| `xdg.enable` | Export the XDG base directory variables |

The option for extra `.zshrc` content changed names between releases (`initExtra`,
`initContent`). Check which one the user's release supports.

## 3. Double `compinit`

Up to three components can call `compinit`:

1. nix-darwin writes `/etc/zshrc` and can call `compinit` there.
2. home-manager `programs.zsh.enableCompletion` adds a call.
3. A user file or a plugin manager adds another.

Find every call: `grep -n compinit /etc/zshrc ${ZDOTDIR:-$HOME}/.zshrc ${ZDOTDIR:-$HOME}/conf.d/*.zsh`.
Keep exactly one. Check the nix-darwin options for zsh completion in the user's release
before disabling the system call.

## 4. Plugins from Nix

```nix
programs.zsh.plugins = [
  {
    name = "zsh-autosuggestions";
    src = pkgs.zsh-autosuggestions;
    file = "share/zsh-autosuggestions/zsh-autosuggestions.zsh";
  }
];
```

Verify the package names and file paths with `nix search nixpkgs zsh-` and by listing the
package output (`ls $(nix build --no-link --print-out-paths nixpkgs#zsh-autosuggestions)/share`).
Nix pins the version through the flake lock file.

## 5. evalcache and the Nix store

Every file in `/nix/store` has mtime 1970. An mtime check never detects an upgrade.
The `_evalcache` function in `performance.md` uses the resolved store path in its cache key.
The path changes on every upgrade, so the cache is rebuilt.

## 6. PATH on nix-darwin

nix-darwin adds its profile directories to `PATH` in the files it generates. macOS
`path_helper` can reorder `PATH` in `/etc/zprofile`. After a change, check the order with
`print -rl -- $path` in a new login shell.
