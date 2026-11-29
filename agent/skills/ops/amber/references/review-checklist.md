# Review checklist (Amber 0.6.0-alpha)

Report each finding with the format in `templates/report.md`. The severity in brackets is the default. Raise it if the impact is worse in context.

## Compiles on 0.6.0-alpha [error]

- [ ] Builtins are called with parentheses: `echo("x")`, `exit(1)`, `cd(d)?`.
- [ ] No name is declared twice in the same scope (variables, constants, functions, parameters, destructuring targets).
- [ ] A failable function with a declared return type ends it in `?`. An infallible function does not.
- [ ] Every command, failable builtin, and failable function call has exactly one handler, or `trust`.
- [ ] No call combines `trust` and `?`.
- [ ] `?` appears only in functions, `main`, or `test` blocks.
- [ ] `fail` uses a non-zero `Int`.
- [ ] Parameters with defaults come after required parameters.
- [ ] No function overloading, nested arrays, mixed-type arrays, or slice assignment.
- [ ] No variable type annotations (`let x: Int`).
- [ ] Operands of `+`, `==`, `<` share a type. `Int` with `Num` is the only allowed mix.
- [ ] `ref` arguments are plain variables.
- [ ] `lock()` appears only in `main` or `test` blocks.
- [ ] `--target` values are valid: `bash`, `bash-4.3`, `bash-3.2`, `zsh`, `ksh`.

## Correctness [error or risk]

- [ ] `Text` to number uses `parse_int` / `parse_num` with a handler, not `as Int`.
- [ ] `Num` to `Int` uses `math_floor` / `math_ceil` / `math_round`, not `as Int`.
- [ ] Every array index that comes from input or arithmetic is checked with `len()`.
- [ ] `main(args)` checks `len(args)` before it reads `args[i]`.
- [ ] Destructuring reads only from arrays that are known to be long enough.
- [ ] No negative array indexes. Use `len(arr) - 1` or `array_last(arr)?`.
- [ ] A `failed` block that does not exit does not leave a variable that later code uses as if it were valid.
- [ ] `status()` is read immediately after the call it describes.
- [ ] Logic that must not run on import is inside `main`.
- [ ] `test` blocks use `assert(...)?` and `assert_eq(...)?`.
- [ ] `env_var_get` callers handle an empty result. `""` means unset or empty.
- [ ] `date_add` / `date_sub` are not used where calendar-exact months or years matter.

## Safety [risk]

- [ ] Every `trust` has a comment that explains why the failure is acceptable.
- [ ] No `trust` on a call whose result is used later.
- [ ] Every interpolated value inside `$ ... $` is in double quotes: `"{value}"`.
- [ ] No shell code is built from input: no `eval`, `sh -c "{x}"`, or `has_failed("{x}")`.
- [ ] Destructive operations (`rm`, `rm(p, true, true)`, `mv`, `chmod`, `chown`, `file_write`) check their path first: not empty, not `/`, inside the expected base directory.
- [ ] `sudo` covers only the commands that need it. Scripts that need root check `is_root()` at startup.
- [ ] No secrets in source. Secrets come from the environment or `input_hidden`.
- [ ] Temporary files go into `temp_dir_create(..., true, true)?`, not fixed `/tmp` names.
- [ ] Scripts that must not run twice at once call `lock()?` in `main`.

## Portability [risk or style]

- [ ] The `--target` matches where the script runs. Stock macOS Bash needs `bash-3.2`.
- [ ] `Int` is used instead of `Num` when decimals are not needed. `Num` adds a `bc` dependency.
- [ ] Required external tools are listed in the header comment and checked with `is_command()` where a missing tool would cause a half-finished change.
- [ ] Commands avoid GNU-only flags when the script must also run on macOS or BSD.

## Style [style]

- [ ] No compiler warnings, or each remaining warning has a justifying comment.
- [ ] snake_case names. `const` for values that never change.
- [ ] If-chains instead of `if` nested in `else`.
- [ ] Builtins and stdlib functions instead of raw commands where one exists (table in `commands.md`).
- [ ] Every parameter and return type is declared.
- [ ] Compiler flags (`#[allow_...]`) appear only with a reason.
- [ ] `pub` functions have `///` doc comments.
