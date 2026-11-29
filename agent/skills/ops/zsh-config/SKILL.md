---
name: zsh-config
description: Creates, edits, reorganizes, debugs and profiles zsh startup configuration, covering .zshenv, .zprofile, .zshrc, ZDOTDIR layout, plugins, completion, prompts and home-manager programs.zsh options. Use when the user sets up or reorganizes a zshrc, moves zsh to ~/.config, asks which environment variables go where, or reports a slow shell start, compinit or plugin manager questions.
---

# zsh Configuration

Apply these rules when working on zsh startup files. For code style inside the files,
also apply the zsh standard of the `shell-script` skill (its zsh 5.9 reference).

## Pointers

| Focus | Mode | Default target | Reference |
|---|---|---|---|
| `profile` | read-only | the user's own startup files | `references/profile.md` |

With no focus, follow sections 1 to 8 and change the configuration.

## 1. Inspect before changing

1. Find the active configuration directory: `print -r -- ${ZDOTDIR:-$HOME}` in the
   user's shell, and look for a `ZDOTDIR` assignment in `~/.zshenv` and `/etc/zshenv`.
2. Read all startup files in order (section 2). Include system files
   (`/etc/zshenv`, `/etc/zprofile`, `/etc/zshrc`) because they run first.
3. Check whether Nix manages the files (symlinks into `/nix/store`, or a home-manager
   or nix-darwin configuration). If so, change the Nix configuration, not the generated
   files. Read `references/nix-home-manager.md`.
4. Find every `compinit` call. More than one call is a defect.

## 2. Startup order

| File | Read by | Content |
|---|---|---|
| `.zshenv` | Every zsh, including scripts | Environment variables only. No output. No subprocesses. |
| `.zprofile` | Login shells | `PATH` |
| `.zshrc` | Interactive shells | Options, completion, keys, aliases, prompt, plugins |
| `.zlogin` | Login shells, after `.zshrc` | Rarely needed |
| `.zlogout` | Login shells, on exit | Cleanup |

- zsh reads `${ZDOTDIR:-$HOME}/.zshenv` first. If `~/.zshenv` sets `ZDOTDIR`, the later
  files come from the new directory. zsh does not read `$ZDOTDIR/.zshenv` automatically.
  The bootstrap must source it.
- macOS: `/etc/zprofile` runs `path_helper`, which reorders `PATH` after `.zshenv`.
  Set `PATH` in `.zprofile`.
- macOS: `/etc/zshrc` sets `HISTFILE` before the user's `.zshrc`. Set `HISTFILE` explicitly.
- macOS Terminal.app opens a login shell for every window.

## 3. Layout

Use the XDG layout in `references/zdotdir-layout.md`:

- `~/.zshenv` holds only the bootstrap (XDG variables, `ZDOTDIR`, source `$ZDOTDIR/.zshenv`).
- `$ZDOTDIR` (`$XDG_CONFIG_HOME/zsh`) holds the startup files, `conf.d/`, `functions/`,
  `completions/`, and a gitignored `local.zsh`.
- Generated files go outside the repository: cache in `$XDG_CACHE_HOME/zsh`, history in
  `$XDG_STATE_HOME/zsh/history`, plugin clones in `$XDG_DATA_HOME/zsh/plugins`.

When a user has a single large `.zshrc`, propose the split before moving code.
Move code in small steps. Keep the shell usable after each step.

## 4. Load order rules

1. Add directories to `fpath` before `compinit`.
2. Call `compinit` exactly once. Use the daily-audit form in `references/performance.md`.
3. Load `fzf-tab` after `compinit` and before widget plugins.
4. Load the syntax-highlighting plugin last.
5. Wrap helper variables of a `conf.d` file in an anonymous function: `() { ... }`.

## 5. Environment variables

| Variable | File |
|---|---|
| `XDG_CONFIG_HOME`, `XDG_CACHE_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME`, `ZDOTDIR` | `~/.zshenv` |
| `EDITOR`, `VISUAL`, `PAGER`, `LESSHISTFILE`, `SHELL_SESSIONS_DISABLE` (macOS) | `$ZDOTDIR/.zshenv` |
| `PATH` | `$ZDOTDIR/.zprofile` |
| `HISTFILE`, `HISTSIZE`, `SAVEHIST` (not exported) | `conf.d/20-history.zsh` |

- Do not set `XDG_RUNTIME_DIR`. Linux sets it at login. On macOS it must never point to a
  shared directory.
- Keep `.zshenv` silent and fast. Scripts and `ssh host cmd` read it.

## 6. Performance

- Measure before optimizing. Use focus `profile` (`references/profile.md`).
- Apply the techniques in `references/performance.md`: one `compinit`, cached
  `eval "$(tool init zsh)"`, no subprocesses at startup, asynchronous prompt.
- Do not recommend deferred loading as a first step. It reduces only the first-command lag.

## 7. Plugins

- Follow `references/plugins.md`. Recommend no framework and 3 to 5 plugins.
- Pin every plugin to a commit. A plugin runs code in every shell.

## 8. Verification

1. Run `zsh -n` on every changed file.
2. Start a new shell with `zsh -i -c exit` and check that it prints no errors.
3. If `zsh-bench` is installed, compare before and after.
4. Tell the user to open a new terminal window to test the login shell path.
