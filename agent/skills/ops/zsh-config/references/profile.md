# Profile zsh startup

Measure first, then change. Never edit the user's startup files during measurement.

## Preconditions

1. Confirm that zsh is installed (`command -v zsh`). If only a remote workspace is available, ask the user to run the commands and paste the output.
2. Read the startup files (`SKILL.md`, sections 1 and 2) to know what to expect.
3. Use `-l` when the user's terminal opens login shells (macOS Terminal.app does).

## Measurements

Run the steps in this order. Skip steps the task did not ask for.

### Felt latency: zsh-bench

- If `zsh-bench` is installed, run it and record first prompt lag, first command lag, command lag and input lag.
- If it is not installed, do not clone it (`git clone https://github.com/romkatv/zsh-bench`) without permission. It is a third-party tool. Report it as not measured.
- zsh-bench needs the hostname or the last part of the current directory in the prompt.

### Functions: zprof

```sh
node scripts/profile-zsh-startup.ts zprof 30
node scripts/profile-zsh-startup.ts -l zprof 30   # login shell
```

The script uses a temporary ZDOTDIR with a shim `.zshenv`, so the user's files stay unchanged. `--help` prints the usage.

### Lines: timed xtrace

```sh
node scripts/profile-zsh-startup.ts trace 25
```

The output lists the slowest lines with their file and line number. The time of a line includes the external commands it starts.

### Fallback

If `/etc/zshenv` sets `ZDOTDIR`, the shim can be bypassed. Then get permission before you add temporary switches to the top and bottom of `.zshrc`:

```zsh
# top of .zshrc
[[ -n $ZPROF ]] && zmodload zsh/zprof
# bottom of .zshrc
[[ -n $ZPROF ]] && zprof
```

Run `ZPROF=1 zsh -i -c exit`. Remove the switches afterwards unless the user wants to keep them.

## Analysis

Map each slow item to a known cause and fix in `references/performance.md`:

| Symptom | Typical cause | Fix |
|---|---|---|
| `compinit`, `compaudit`, `compdump` high | Several `compinit` calls, or an audit on every start | One call, daily audit |
| `eval` lines with tool init | `eval "$(tool init zsh)"` | `_evalcache` |
| `nvm`, `pyenv`, `conda` | Version manager init | mise, or load on first use |
| `git` in prompt functions | Synchronous git status | Asynchronous prompt |
| Many `source` lines of one framework | Oh My Zsh or Prezto | Load only the needed plugins |
| `mkdir`, `uname`, `cat` at startup | Subprocesses | zsh built-in forms |

## Report

1. Baseline numbers, with the tool that produced them.
2. The top items, each with cause, proposed fix and expected effect. Mark each expected effect as an estimate.
3. Propose the fixes. Apply none in read-only mode.
4. After a fix in a later apply run, measure again with the same tool and report before and after.
