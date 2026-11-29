# Tooling

Check which tools are installed before running them (`command -v tool`). Report missing
tools. Do not install tools without permission.

## Syntax checks

| Dialect | Command | Notes |
|---|---|---|
| POSIX sh | `dash -n file` | Falls back to `sh -n file`. `bash --posix -n` accepts bash features. |
| bash | `bash -n file` | Parses with the installed bash version, which may be newer than the target. |
| zsh | `zsh -n file` | The only syntax check for zsh. |

## shellcheck

- Supports sh, bash, dash and ksh. It does not support zsh.
- Run: `shellcheck -s sh file` or `shellcheck -s bash file`. Without `-s`, it reads the shebang.
- Use `-x` to follow `source` statements. Use `-S warning` to hide style notes.
- Set the dialect for files without a shebang with a directive on line 2:
  `# shellcheck shell=bash`
- Disable a check only on the line that needs it, with a reason:

```bash
# shellcheck disable=SC2086 # word splitting is intended: $flags holds several options
cmd $flags
```

- Put project-wide settings in `.shellcheckrc`.
- shellcheck does not check the bash version. It does not report bash 4 features in code
  for bash 3.2.

## shfmt

- Supports POSIX sh, bash, mksh and bats. v3.13.0 added zsh to the parser and formatter.
  zsh support is incomplete.
- Select the dialect: `shfmt -ln posix`, `-ln bash`, `-ln zsh`. Without `-ln`, shfmt reads
  the file extension and shebang.
- Respect the project's settings in `.editorconfig`:

```ini
[*.{sh,bash}]
indent_style = space
indent_size = 2
switch_case_indent = true
binary_next_line = true
```

- Show changes without writing: `shfmt -d file`. Write changes: `shfmt -w file`.
- Known problem: shfmt treats every array subscript as arithmetic. It changes
  `arr[a-b]` to `arr[a - b]`. In bash, quote assoc keys: `arr["a-b"]`. In zsh, use
  variable keys: `arr[$k]`. Quotes in zsh subscripts can become part of the key.
- shfmt cannot be disabled for a range of lines. Exclude affected files instead.
- Pin the shfmt version in CI and dev shells.

## checkbashisms

- From the Debian `devscripts` package. Reports bash features in `#!/bin/sh` scripts.
- Run: `checkbashisms file`.

## Tests

| Tool | Dialects | Notes |
|---|---|---|
| bats-core | bash (tests), any shell (code under test) | `@test` blocks, `run`, `$status`, `$output` |
| Direct runs | all | Run the script under each target shell: `dash`, `busybox sh`, `/bin/bash` (macOS), `zsh -f` |

- Test bash 3.2 code in a container: `docker run --rm -v "$PWD":/w -w /w bash:3.2 bash file`.
  Verify the image tag exists first.
- Test success, failure and boundary cases: empty input, spaces and newlines in names,
  missing files, unset variables.

## Example `justfile` recipes

```just
lint:
    shellcheck -s bash scripts/*.bash
    shellcheck -s sh scripts/*.sh
    find zsh -name '*.zsh' -exec zsh -n {} \;

fmt-check:
    shfmt -d -ln bash scripts/*.bash
    shfmt -d -ln posix scripts/*.sh
```

## Nix dev shell packages

`shellcheck`, `shfmt`, `dash`, `bats`, `zsh`, `bash` (current), and `busybox` (for `busybox sh`).
Check attribute names with `nix search nixpkgs <name>`.
