# Shell commands (Amber 0.6.0-alpha)

`$ ... $` is the only way to run raw shell code. Every command can fail, so every command needs a handler (see `error-handling.md`).

## Forms

```amber
$ mkdir -p "{dir}" $?                          // statement: output goes to stdout
const branch = $ git rev-parse --abbrev-ref HEAD $?   // expression: captures stdout as Text
$ test -d "{dir}" $ succeeded { echo("exists") }
```

- As an expression, the command returns its stdout as `Text`. Trailing newlines are removed, as in shell `$(...)`.
- Pipes, redirections, `&&`, subshells, and `\` line continuations work inside `$ ... $`.
- Start a background job with `&`, then use `pid()`, `await(...)`, and `disown(...)`:

  ```amber
  trust $ long_task > /tmp/task.log 2>&1 & $
  const job = pid()
  await(job)?
  ```

## Interpolation and quoting

`{expr}` inserts a value into the command. **The value is inserted without quotes.** The shell then applies word splitting and glob expansion to it.

| Write | Generated shell | Safe |
|---|---|---|
| `$ rm "{path}" $` | `rm "${path}"` | yes |
| `$ rm {path} $` | `rm ${path}` | **no**: `my file.txt` becomes two arguments, `*` expands |
| `$ echo '{name}' $` | quotes are rebalanced so the value is still expanded | yes |

Rules:

- Always put interpolated values in double quotes inside commands.
- Never build a command from user input with `eval`, `sh -c "{input}"`, or `bash -c "{input}"`.
- Validate input before it reaches a destructive command (`rm`, `mv`, `chmod`, `chown`, `dd`).
- To write a literal `$` inside a command, escape it: `$ echo \$HOME $`. An unescaped `$` closes the command.
- To pass `\n` to `printf` or `echo -e`, write `\\n`. A plain `\n` puts a real newline into the command source.
- A literal `{` needs `\{`: `$ awk '\{print $1}' file.txt $` (also escape `$1` as `\$1`).

## Modifiers

Modifiers go before a command, a function call, or a block. You can combine them in any order. Each modifier may appear only once.

| Modifier | Effect |
|---|---|
| `silent` | Hides stdout. Does not change failure handling. |
| `suppress` | Hides stderr. Does not change failure handling. |
| `trust` | Removes the failure-handling requirement. Cannot be combined with `?`. |
| `sudo` | Runs with `sudo`, or `doas` if `sudo` is missing. Does nothing when the script already runs as root. |

```amber
silent $ apt-get update $?
suppress $ grep -q "x" file.txt $ succeeded { echo("found") }
sudo $ systemctl restart nginx $?
sudo dir_create("/opt/app")?

silent trust {                        // block form applies to every statement inside
    $ pkill -f old-worker $
    $ rm -f /tmp/old-worker.sock $
}
```

- Do not use `silent` with the `ls()` builtin: `silent` hides the output that `ls()` returns. Use `suppress` to hide its errors.
- `sudo` does not check that elevation succeeded. If neither `sudo` nor `doas` exists, the command runs unprivileged and fails. Check `is_root()` from `std/env` first when root is required.
- Apply `sudo` to the smallest number of commands that need it.

## Prefer builtins and stdlib

| Instead of | Use |
|---|---|
| `$ cd "{d}" $` | `cd(d)?` |
| `$ mv "{a}" "{b}" $` | `mv(a, b)?` |
| `$ cp -f "{a}" "{b}" $` | `cp(a, b, true)?` |
| `$ rm -rf "{p}" $` | `rm(p, true, true)?` |
| `$ touch "{f}" $` | `touch(f)?` |
| `$ mkdir -p "{d}" $` | `dir_create(d)?` (`std/fs`) |
| `$ test -f "{f}" $` | `file_exists(f)` (`std/fs`) |
| `$ cat "{f}" $` | `file_read(f)?` (`std/fs`) |
| `$ command -v x $` | `is_command("x")` (`std/env`) |
| `$ echo "$VAR" $` | `env_var_get("VAR")?` (`std/env`) |
| `$ sleep 2 $` | `sleep(2)?` |
| `$ curl -fsSL "{u}" $` | `fetch(u)?` (`std/http`) |

Builtins and stdlib functions type-check their arguments and quote values correctly.
