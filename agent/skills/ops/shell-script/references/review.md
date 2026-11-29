# Review

Review shell files against the dialect standards. Change no file.

## Scope

1. Use the files or directories named in the task.
2. Without them, use the shell files changed in the current git branch (`git diff --name-only` against the merge base), plus staged and unstaged changes.
3. Without git changes, report that no target was given and stop.
4. Include files without an extension that have a shell shebang.

## Dialect

- Use the target named in the task. It overrides the shebang.
- Otherwise determine the dialect per file with section 1 of `SKILL.md`.
- Read the matching reference, plus `references/gotchas.md` and `references/dialect-matrix.md`.
- For zsh startup files, also load the `zsh-config` skill.

## Automated checks

Run each installed tool. Record the missing ones.

| Dialect | Commands |
|---|---|
| POSIX sh | `dash -n FILE` (or `sh -n FILE`), `shellcheck -s sh FILE`, `checkbashisms FILE` |
| bash | `bash -n FILE`, `shellcheck -s bash FILE` |
| zsh | `zsh -n FILE` |
| all | `shfmt -d -ln <dialect> FILE` only when the project uses shfmt |

Treat tool output as input, not as the review. Confirm each finding by reading the code. Discard false positives and say why. Running a tool is allowed in read-only mode; running the reviewed script is not.

## Checklist

1. **Correctness**: quoting, word splitting, glob behaviour, exit status handling, `set -e` limits, arithmetic status, array expansion, off-by-one errors in zsh ports.
2. **Dialect conformance**: features that the declared target lacks. For bash 3.2 check every bash 4+ feature by hand, because shellcheck does not check the version.
3. **Security**: `eval` on input, unvalidated arguments, unsafe temporary files, secrets in arguments or files, `curl | sh`, relative commands in privileged scripts, `rm -rf` with variables that can be empty.
4. **Robustness**: missing cleanup traps, unchecked `cd`, missing `--`, unhandled missing tools, CRLF line endings, behaviour on empty input and on names with spaces or newlines.
5. **Portability of utilities**: GNU-only or BSD-only options for the target platforms.
6. **Performance**: subprocesses in loops, repeated command substitutions, `cat` into pipes, startup cost in shell configuration files.
7. **Style**: the universal rules and the dialect style rules. Report style last.

## Output

Start with a one-line verdict. Then list findings, most severe first.

| Severity | Meaning |
|---|---|
| Critical | Data loss, security hole, or the script fails on its declared target |
| High | Wrong result or failure in a realistic case |
| Medium | Failure in an edge case, or a portability problem for a stated target |
| Low | Robustness or maintainability problem |
| Nit | Style |

Per finding give:

- **Location**: `file:line`.
- **Status**: *Confirmed* (follows from the code, or a check reproduced it) or *Potential* (depends on input, environment or intent). Never present a potential risk as confirmed.
- **Impact**: what goes wrong, with a concrete input or environment.
- **Fix**: the corrected code, as text. Do not apply it.

End with the checks that ran and their result, the missing tools with an install hint, and the code paths that were not executed.
