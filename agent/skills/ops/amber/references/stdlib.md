# Standard library (Amber 0.6.0-alpha)

Signatures are copied from the stdlib source at the `0.6.0-alpha` tag. A return type ending in `?` means the function is failable. Functions marked **(failable)** have no declared return type but can fail. Handle every failable call (see `error-handling.md`).

```amber
import { split, trim } from "std/text"   // preferred: named imports
import * from "std/fs"                   // allowed: only used functions are compiled in
```

## Contents

- std/text
- std/fs
- std/env
- std/array
- std/math
- std/date
- std/http
- std/test
- External tools used by the stdlib

## std/text

| Signature | Notes |
|---|---|
| `parse_int(text: Text): Int?` | The only correct way to turn `Text` into `Int` |
| `parse_num(text: Text): Num?` | `Text` to `Num` |
| `split(text: Text, delimiter: Text): [Text]` | |
| `split_lines(text: Text): [Text]` | |
| `split_words(text: Text): [Text]` | Splits on spaces |
| `split_chars(text: Text): [Text]` | |
| `join(list: [Text], delimiter: Text): Text` | |
| `trim(text: Text): Text` | Also `trim_left`, `trim_right` |
| `lowercase(text: Text): Text` | Also `uppercase`. Uses `tr` |
| `capitalized(text: Text): Text` | |
| `reversed(text: Text): Text` | Uses `rev` |
| `replace(source, search, replace)` | All occurrences, plain text |
| `replace_one(source, search, replace)` | First occurrence |
| `replace_regex(source: Text, search: Text, replace_text: Text, extended: Bool = false): Text` | Uses `sed`. `extended = true` enables ERE and capture groups |
| `match_regex(source: Text, search: Text, extended: Bool = false): Bool` | Uses `sed` |
| `match_regex_any(text: Text, terms: [Text]): Bool` | |
| `text_contains(source: Text, search: Text): Bool` | Also `text_contains_any`, `text_contains_all` with `searches: [Text]` |
| `starts_with(text: Text, prefix: Text): Bool` | |
| `ends_with(text: Text, suffix: Text): Bool` | |
| `slice(text: Text, index: Int, length: Int = 0): Text` | 0-based. Negative `index` counts from the end. `length = 0` means to the end |
| `char_at(text: Text, index: Int): Text` | Negative `index` counts from the end |
| `lpad(text: Text, pad: Text, length: Int): Text` | Also `rpad`, `cpad` |
| `zfill(text: Text, length: Int): Text` | Left-pads with zeros |
| `count_chars(text: Text): Int` | Also `count_words`, `count_lines` |
| `sort_lines(text: Text, desc: Bool = false, numeric: Bool = false): Text` | |
| `uniq_lines(text: Text, remove_all: Bool = false): Text` | |

## std/fs

| Signature | Notes |
|---|---|
| `file_exists(path: Text): Bool` | Regular file |
| `dir_exists(path: Text): Bool` | |
| `file_read(path: Text): Text?` | |
| `file_write(path: Text, content: Text): Text?` | Overwrites |
| `file_append(path: Text, content: Text): Text?` | |
| `dir_create(path: Text): Null?` | Creates missing parents (`mkdir -p`) |
| `temp_dir_create(template: Text = "tmp.XXXXXXXXXX", auto_delete: Bool = false, force_delete: Bool = false): Text?` | Returns the path. `auto_delete` removes it at exit with `rmdir` (empty directories only). Add `force_delete` for `rm -rf`. Auto-delete is skipped on `ksh` |
| `file_chmod(path: Text, mode: Text): Null?` | `mode` is text, for example `"755"` |
| `file_chown(path: Text, user: Text): Null?` | |
| `symlink_create(origin: Text, destination: Text): Null?` | Replaces an existing destination |
| `file_glob(path: Text): [Text]` | Glob pattern, for example `"logs/*.log"` |
| `file_glob_all(paths: [Text]): [Text]` | |
| `file_compress(files: [Text], target: Text): Null?` | Format from the target extension: tar.gz, tar.xz, zip, 7z, ... |
| `file_extract(path: Text, target: Text): Null?` | Format from the file extension |

## std/env

| Signature | Notes |
|---|---|
| `env_var_get(name: Text): Text?` | Returns `""` for an unset variable (it does not fail). Use `env_var_test` to tell "unset" from "empty" |
| `env_var_test(name: Text): Bool` | Is the variable set |
| `env_var_set(name: Text, val: Text \| Int \| Bool): Null?` | |
| `env_const_set(name: Text, val: Text \| Int \| Bool): Null?` | Read-only variable. `true` is stored as `1` |
| `env_var_unset(name: Text): Null?` | |
| `env_var_load(var: Text, file: Text = ".env"): Text` | Reads from the file if not already set |
| `env_file_load(file: Text = ".env"): Null` | |
| `is_command(command: Text): Bool` | Is the program on `PATH` |
| `is_root(): Bool` | |
| `has_failed(command: Text): Bool` | **Evaluates `command` as shell code.** Never pass user input |
| `input_prompt(prompt: Text): Text` | |
| `input_hidden(prompt: Text): Text` | Use for passwords and tokens |
| `input_confirm(prompt: Text, default_yes: Bool = false): Bool` | |
| `echo_info(message: Text): Null` | Also `echo_success`, `echo_warning` |
| `echo_error(message: Text, exit_code: Int = 1): Null` | Prints, then **exits** when `exit_code > 0` |
| `echo_colored(message: Text, color: Text \| Int): Null` | Color names: black, red, green, yellow, orange, blue, purple, cyan, gray, white |
| `bold(message: Text): Text` | Also `italic`, `underlined` |
| `styled(message: Text, style: Int, fg: Int \| Text, bg: Int \| Text): Text` | For use with `printf` |
| `printf(format: Text, args: [Text] = []): Null` | |
| `escaped(text: Text): Text` | Escapes text for `printf` |
| `shopt_enable(optname: Text, set_opt: Bool = false): Null?` | Also `shopt_disable`. On Bash, `set_opt = true` targets `set -o` options. Zsh uses `setopt`, ksh uses `set -o` |
| `pgrep(pattern: Text): [Int]` | Also `pgrep_exact(name)` |
| `kill(process_id: Int, signal: Text = "TERM"): Null?` | |
| `pkill(pattern: Text): Null?` | Also `pkill_exact`, `pkill_force` (SIGKILL) |
| `mount(source: Text, target: Text, options: Text = ""): Null?` | Needs root. Also `umount`, `umount_force` |
| `uname_os(): Text` | Also `uname_all`, `uname_machine`, `uname_nodename`, `uname_kernel_name`, `uname_kernel_release`, `uname_kernel_version` |

## std/array

| Signature | Notes |
|---|---|
| `array_contains(array, value)` | Returns `Bool` |
| `array_find(array, value): Int` | Index of the first match, or `-1` |
| `array_find_all(array, value): [Int]` | |
| `array_first(array)` | **(failable)** Fails on an empty array |
| `array_last(array)` | **(failable)** Fails on an empty array |
| `array_pop(ref array)` | **(failable)** Removes and returns the last element |
| `array_shift(ref array)` | **(failable)** Removes and returns the first element |
| `array_extract_at(ref array: [], index: Int)` | **(failable)** Removes and returns the element at `index` |
| `array_remove_at(ref array: [], index: Int): Null` | Does nothing if `index` is out of range |
| `array_filled(size, value = 0)` | Empty array if `size < 0` |
| `sort(ref array: [], desc: Bool = false, version_sort: Bool = false): Null` | Sorts in place |
| `sorted(array: [], desc: Bool = false, version_sort: Bool = false): []` | Returns a sorted copy |

## std/math

| Signature | Notes |
|---|---|
| `math_sum(list)` | Sum of an `[Int]` or `[Num]` |
| `math_abs(number)` | |
| `math_floor(number: Num): Int` | Uses `bc` |
| `math_ceil(number: Num): Int` | Uses `bc` |
| `math_round(number: Num): Int` | Uses `bc` |

## std/date

All timestamps are Unix epoch **seconds**.

| Signature | Notes |
|---|---|
| `date_now(): Int` | |
| `date_format_posix(date: Int, format: Text = "%F %T", utc: Bool = false): Text?` | `strftime` format |
| `date_from_posix(date: Text, format: Text = "%F %T", utc: Bool = false): Int?` | Parses text to epoch seconds |
| `date_add(date: Int, amount: Int, unit: Text): Int?` | Units: `years`, `months`, `days`, `hours`, `minutes`, `seconds`. Fails on another unit |
| `date_sub(date: Int, amount: Int, unit: Text): Int?` | Same units |

`date_add` and `date_sub` use fixed lengths: a year is 365 days and a month is 30 days. For calendar-exact math, use `date_from_posix` on a computed date string.

## std/http

| Signature | Notes |
|---|---|
| `fetch(url: Text, method: Text = "GET", data: Text = "", headers: [Text] = [""]): Text?` | Uses `curl`, `wget`, or similar. Falls back to Bash network sockets. For a POST body, add a header such as `"content-type: application/json"` |
| `file_download(url: Text, path: Text): Null?` | Tries `curl`, `wget`, then `aria2c`. Fails if none exists |

## std/test

| Signature | Notes |
|---|---|
| `assert(condition: Bool)` | **(failable)** Prints `Assertion failed` and fails with code 1 |
| `assert_eq(left, right)` | **(failable)** Prints both values and fails with code 1 |

Always write `assert(...)?` and `assert_eq(...)?`. See `testing.md`.

## External tools used by the stdlib

| Tool | Needed by |
|---|---|
| `bc` | any `Num` arithmetic, `math_floor`, `math_ceil`, `math_round` |
| `sed` | `replace_regex`, `match_regex`, `trim_left`, `trim_right` |
| `tr` | `lowercase`, `uppercase` |
| `rev` | `reversed` |
| `date` | `std/date` |
| `curl` / `wget` / `aria2c` | `std/http` |
| `tar`, `zip`, `7z`, ... | `file_compress`, `file_extract` |

List the tools a script needs in its header comment. Check them at startup with `is_command(...)` when a missing tool would cause damage halfway through.
