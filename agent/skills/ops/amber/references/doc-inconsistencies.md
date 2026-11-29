# Doc inconsistencies (Amber 0.6.0-alpha)

The 0.6.0-alpha docs (https://docs.amber-lang.com/0.6.0-alpha) contradict themselves or the compiler in the places below. Each entry was checked against the compiler source at the `0.6.0-alpha` tag (commit `461df80`): the compiler modules, the stdlib `.ab` files, and the compiler's test fixtures. This skill follows the "Verified" column. If a user quotes the docs on one of these points, explain the difference.

## The docs contradict each other

| # | Topic | Docs | Verified behavior |
|---|---|---|---|
| 1 | Return type with typed parameters | Functions page: required. Union Types page, `std/test`, Backup Rotator example: omitted | Optional. The compiler infers it. This skill still requires it for clarity |
| 2 | `exited(code)` | Commands page: `(code)` is required. Error Handling page: optional | Optional. `exited()` with empty parentheses is an error |
| 3 | `Text + Int` | Expressions page: error. Type System page: gives `Text` | Error: `Expected both operands to be of the same type`. Only `Int` with `Num` mixes (gives `Num`) |
| 4 | Empty array `[]` | Data Types / Arrays pages: inferred from later use. Type System page: annotation required | `let a = []` works. The first use fixes the type |
| 5 | Type of `[1, 2, 3]` and `0..10` | Data Types / Arrays pages: `[Num]`. Type System page: `[Int]` | `[Int]` |
| 6 | `date_add` / `date_sub` units | Date page: "epoch in milliseconds". `date_now` returns seconds | Seconds. A year is 365 days and a month is 30 days. An unknown unit fails |
| 7 | `status()` | Error Handling page: exit code of the latest *failing* call. Commands page: the previous command | The most recent command or failable call, including successful ones |
| 8 | Unused functions | Functions page: "not parsed until used" | Always parsed. Only generic type checking waits for a call |
| 9 | `as` casts | Type System page: unsupported conversions warn. As Cast page: any cast is allowed | Casts never convert at runtime. Warnings only for `Text` to another type, some array casts, and `Null`/array casts. `3.7 as Int` compiles silently and stays `3.7` |
| 10 | `import *` | Importing page: imports all functions | Imports all `pub` functions and `pub` variables |
| 11 | Failable builtins | What's New and Builtins pages each list a subset | Failable: `cd`, `cp`, `ls`, `lines`, `lock`, `mv`, `rm`, `sleep`, `touch`, `await`. All other builtins are infallible |

## Wrong or unsafe examples in the docs

| # | Topic | Docs | Verified behavior |
|---|---|---|---|
| 12 | Target names | Usage / What's New pages: `--target bash3.2` | Valid values: `bash-4.3` (alias `bash`), `bash-3.2`, `zsh`, `ksh`. Without `--target`, the compiler targets the shell it runs under, falling back to `bash-4.3` |
| 13 | Command interpolation | Commands page: `$ cat {file_path} $` | Values are inserted unquoted, so word splitting and globbing apply. Write `$ cat "{file_path}" $` |
| 14 | Assertions | Testing and `std/test` pages: `assert(x)` with no `?` | `assert` / `assert_eq` are failable, and test blocks implicitly trust unhandled failures. Without `?`, a failed assertion fails the test only if it is the last statement. Write `assert(x)?` |
| 15 | `file_download` | HTTP page: called with no handler | Returns `Null?`. It needs `?`, `failed`, or another handler |
| 16 | `AMBER_HEADER` / `AMBER_FOOTER` | Usage page: implies the value is the header text | The value is a file path. The header file also supports `{{ shell }}` |
| 17 | `len`, `join`, `sum` | Arrays page: "documented in the stdlib Array module" | `len` is a builtin, `join` is in `std/text`, `math_sum` is in `std/math` |
| 18 | Example style | Error Handling page: `processFile`, `safeDivision`, `readFile` | camelCase names produce a warning. `readFile` does not exist; the stdlib function is `file_read` |
| 19 | Text escapes | Data Types page: `\$` and `\'` give literal `$` and `'` in text | In `"text"`, `\$` and `\'` stay as written (backslash included). A bare `$` is already literal in text. `\$` is the escape for a literal `$` inside `$ ... $`. `\"` is an escape only in text |
| 20 | Backup Rotator example | `fun create_backup(...): Int?` returns a meaningless `0` | Use `: Null?` for a failable function with no result |

## Behavior the docs do not describe

| Topic | Verified behavior |
|---|---|
| `--minify` | Exists, only on `amber build` |
| `?` scope | Valid in functions, `main`, **and `test` blocks** |
| `lock()` | Optional path (default `/tmp/<script name>.lock`). Only in `main` or `test` blocks. Removes the lock file at exit |
| `sudo` modifier | Uses `sudo`, or `doas` if `sudo` is missing, only when not root. Does nothing as root |
| Negative indexes | Tested only on `bash-4.3`. Rejected on `ksh` and not supported on `bash-3.2` |
| Destructuring a short array | Runtime out-of-bounds error |
| Combining handlers | `succeeded` + `failed`, `exited` + `failed`, `exited` + `succeeded` are errors |
| One-statement handlers | `call() failed: statement` (also `succeeded:` and `exited:`) |
| `fail 0` | Compile error |
| Handler on an infallible call | Warning `Function 'x' cannot fail` |
| Variable type annotations | Not supported. Types come from the initial value |
| `cp` builtin | Always recursive (`cp -r`). `force` adds `-f` |
| `ls(..., recursive = true)` | The returned array includes directory header lines such as `./a:` |
| `env_var_get` | Returns `""` for an unset variable. It does not fail |
| `temp_dir_create(auto_delete = true)` | Uses `rmdir` at exit (empty directories only). `force_delete = true` uses `rm -rf`. Skipped on `ksh` |
| `has_failed(command)` | Evaluates its argument as shell code |
