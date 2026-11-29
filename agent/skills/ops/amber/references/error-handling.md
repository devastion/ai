# Failure handling (Amber 0.6.0-alpha)

Amber does not compile code that ignores a possible failure. Three things can fail:

- Shell commands: `$ ... $`
- Failable builtins: `cd`, `cp`, `ls`, `lines`, `lock`, `mv`, `rm`, `sleep`, `touch`, `await`
- Failable functions: user functions and stdlib functions that contain `fail` or an unhandled `?`

## Declaring a failable function

```amber
fun load_config(path: Text): Text? {      // return type ends with ?
    if not file_exists(path): fail 2      // fail with exit code 2
    return file_read(path)?               // propagate file_read's exit code
}

fun prepare(dir: Text): Null? {           // failable, returns nothing
    dir_create(dir)?
}
```

Rules:

- A function that contains `fail N` or an unhandled `?` is failable.
- If a failable function declares a return type, the type must end in `?`. Error: `Failable functions must have a '?' after the type name`.
- If an infallible function declares a return type, the type must not end in `?`. Error: `Infallible functions must not have a '?' after the type name`.
- `fail` takes a non-zero `Int` exit code. `fail 0` is an error.
- When a function fails through `?`, it returns the failing exit code. Its return value is reset to the type's default.

## Handling a failable call

Attach **exactly one** handler to every failable call. `trust` is the only exception: it is a modifier, not a handler.

| Form | Runs when | Exit code |
|---|---|---|
| `call()?` | on failure: propagates and returns or exits | same code |
| `call() failed { ... }` | on failure only | `status()` |
| `call() failed(code) { ... }` | on failure only | `code: Int` |
| `call() succeeded { ... }` | on success only | — |
| `call() exited { ... }` | always | `status()` |
| `call() exited(code) { ... }` | always | `code: Int` |
| `call() failed: statement` | one-statement form (also for `succeeded:` and `exited:`) | — |
| `trust call()` | never: failure is ignored | `status()` |

```amber
const config = load_config("app.conf") failed(code) {
    echo_error("Cannot load app.conf (exit {code})", code)
}

$ systemctl is-active nginx $ succeeded {
    echo("nginx is running")
}

rm(tmp_dir, true, true) exited(code) {
    echo("cleanup finished with {code}")
}
```

Rules:

- `?` works only inside a function body, the `main` block, or a `test` block. Error at the top level: `The '?' operator can only be used in the main block or inside a function body`.
- In `main`, `?` exits the script with the failing code. In a function, `?` returns the failing code to the caller.
- `trust` and `?` on the same call is an error, even if the function cannot fail.
- One call cannot have two handlers. `succeeded` + `failed`, `exited` + `failed`, and `exited` + `succeeded` are all errors.
- An empty parameter list is an error: `failed()` and `exited()`. Omit the parentheses or name the code.
- A handler on a call that cannot fail produces the warning `Function 'x' cannot fail`. Remove the handler.
- After a `failed` block, the call's value has the non-failable type (`Text?` becomes `Text`). If the block does not leave the scope, the variable keeps whatever the call produced: the type's default for a function, the captured output for a command. If the value matters, end the block with `exit(...)`, `return ...`, or `fail ...`.
- `?` can appear inside expressions: `if parse_int(raw)? > 10 { ... }`, `echo("{len($ ls $?)}")`.

## `trust`

`trust` removes the requirement to handle failure. The compiled script continues after the failure.

```amber
trust $ rm -f /tmp/app.pid $      // acceptable: a missing pid file is not an error
trust {                           // block form: everything inside is trusted
    $ pkill -f old-worker $
    $ rm -f /tmp/old-worker.sock $
}
```

- Use `trust` only when failure is truly acceptable, and add a comment that says why.
- Never use `trust` to read data you then depend on. `const v = trust parse_int(x)` silently gives `0` for bad input.
- Inside a `test` block, every call is implicitly trusted. A failure without `?` is ignored there. See `testing.md`.

## `status()`

`status()` returns the exit code of the most recent command or failable call, whether it succeeded or failed.

```amber
trust $ grep -q "ready" status.txt $
if status() == 0 {
    echo("ready")
}
```

- Read `status()` immediately after the call it describes. Any later command overwrites it.
- Prefer a handler (`failed(code)`, `exited(code)`) over `status()`.
- `status` without parentheses is deprecated.

## Choosing a strategy

| Situation | Use |
|---|---|
| The caller can decide what to do | `?` (make the function failable) |
| The script cannot continue | `failed { echo_error("...", 1) }` or `failed { ...; exit(1) }` |
| There is a fallback value | a helper function that returns the fallback from the `failed` block (see below) |
| Only success matters (a probe) | `succeeded { ... }` |
| Cleanup that must always run | `exited(code) { ... }` |
| Failure is harmless, for example `rm -f` | `trust` with a comment |

Fallback value pattern:

```amber
fun port_or_default(raw: Text): Int {
    const port = parse_int(raw) failed {
        return 8080
    }
    return port
}
```

`return` inside a `failed` block returns from the enclosing function. Because the block handles the failure, `port_or_default` stays infallible.
