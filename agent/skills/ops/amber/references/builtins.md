# Builtins (Amber 0.6.0-alpha)

Builtins need no import. Always call them with parentheses. Calling a builtin without parentheses (`echo "x"`) is deprecated and produces a warning.

## Failable builtins

Each call needs `?`, `failed`, `succeeded`, `exited`, or `trust` (see `error-handling.md`).

| Builtin | Arguments | Returns | Notes |
|---|---|---|---|
| `cd(path)` | `Text` | — | Changes the script's working directory |
| `mv(src, dst)` | `Text`, `Text` | — | No flags |
| `cp(src, dst, force)` | `Text`, `Text`, optional `Bool` (default `false`) | — | Always copies recursively (`cp -r`). `force = true` adds `-f` |
| `rm(path, recursive, force)` | `Text`, optional `Bool`, optional `Bool` (defaults `false`) | — | `rm(p, true, true)` = `rm -rf` |
| `touch(path)` | `Text` | — | |
| `ls(path, all, recursive)` | optional `Text` (default `.`), optional `Bool`, optional `Bool` | `[Text]` | `all` includes dotfiles (`-A`). With `recursive`, the array also holds directory headers such as `./a:`. For recursive file lists, prefer `file_glob` (`std/fs`) |
| `lines(path)` | `Text` | `[Text]` | In `for line in lines(p)?`, the file is streamed. Assigned to a variable, the whole file is read into memory |
| `sleep(seconds)` | `Int` or `Num` (≥ 0) | — | |
| `lock(path)` | optional `Text` (default `/tmp/<script name>.lock`) | — | Fails if the lock file exists. Removes the file when the script exits. **Only in `main` or `test` blocks** |
| `await(pids)` | `Int` or `[Int]` | — | Waits for background jobs |

## Infallible builtins

A handler on these produces a warning.

| Builtin | Arguments | Returns | Notes |
|---|---|---|---|
| `echo(value)` | any | — | Prints the value and a newline |
| `exit(code)` | `Int` only | — | Ends the script. `exit(1.5)` and `exit("x")` are errors |
| `len(value)` | `Text` or array | `Int` | Character count, or element count |
| `status()` | — | `Int` | Exit code of the most recent command or failable call |
| `pwd()` | — | `Text` | Current directory (`$PWD`) |
| `clear()` | — | — | Clears the terminal |
| `pid()` | — | `Int` | PID of the most recent background job (`$!`) |
| `disown(pids)` | optional `Int` or `[Int]` | — | Detaches jobs from the shell. With no argument, detaches the most recent job |
| `shellname()` | — | `Text` | `"bash"`, `"zsh"`, or `"ksh"` at runtime |
| `shellversion()` | — | `[Int]` | For example `[5, 2, 21]`. Compare with arrays: `shellversion() < [4, 3]` |
| `nameof(x)` | a variable, or a strictly typed function | `Text` | The name used in the generated shell. A generic or union-typed function is an error |

## Examples

```amber
import { file_exists } from "std/fs"

main {
    lock()?                                  // one instance at a time
    cd("/srv/app")?
    if not file_exists("config") {
        cp("config.example", "config")?
    }
    for line in lines("hosts.txt")? {
        echo("host: {line}")
    }
    for file in ls("/var/log", false, false)? {
        echo(file)
    }
    trust $ worker --once & $
    await(pid())?
    rm("/tmp/app-cache", true, true)?
}
```
