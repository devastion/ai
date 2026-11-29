# New script

Create a new script from the template for its dialect.

## Inputs

- Dialect. If it is missing, choose with these rules and state the choice:
  - Runs in CI, containers or on unknown systems: POSIX sh.
  - Runs on stock macOS without Homebrew bash: bash 3.2.
  - Needs arrays or associative arrays on Linux or with Homebrew bash: bash.
  - Personal tool or zsh function for the user's own shell: zsh.
  - No signal at all: bash, as in the Defaults of `SKILL.md`.
- Name. If it is missing, derive a kebab-case name from the purpose.
- Purpose. If it is unclear, take the most reasonable reading and state it.

## Templates

| Dialect | Template | File extension |
|---|---|---|
| POSIX sh | `templates/posix.sh` | `.sh` |
| bash 5.x | `templates/bash.bash` | `.bash` or none |
| bash 3.2 | `templates/bash32.bash` | `.bash` or none |
| zsh | `templates/zsh.zsh` | `.zsh` or none |

Each template has a shebang, strict mode, `usage`, `die`, logging to stderr, option parsing (`-h`, `-v`, `-o FILE`), a cleanup trap and `main "$@"` on the last line.

## Steps

1. Read the template and the dialect reference named in `SKILL.md`.
2. Copy the template to the new file. Replace `NAME` and the description line.
3. Replace the example logic (line counting) with the requested logic. Keep the structure.
4. Remove template parts the script does not need, such as the temporary directory.
5. For zsh function files on `fpath`, write only the function body. Add no shebang.
6. Make the file executable (`chmod +x`) when it is a script.
7. Run the syntax check and the linter for the dialect.
8. Run the script once with `-h` and once with a realistic input, if the shell is installed.
9. Apply the Python threshold of `SKILL.md`: if the purpose meets it, say so before you write bash.

## Report

State the dialect and why, the checks that ran, and anything that was not executed.
