# Port

Convert a shell file to another dialect without changing its behaviour.

## Inputs

- The source file. If it is missing, report that and stop.
- The target dialect. If it is missing, report that and stop.
- The source dialect, from section 1 of `SKILL.md`.

## Preparation

1. Read the source and target references named in `SKILL.md`, and `references/dialect-matrix.md`.
2. Run the source syntax check (`bash -n`, `zsh -n`, `dash -n`) to confirm the source parses.
3. List every construct that the target lacks or treats differently. Use the matrix rows and the "Do not use / Use instead" tables of the target reference.

## Constructs without an equivalent

Some features have no direct replacement in the target: associative arrays in POSIX sh, `coproc` in bash 3.2, floating-point arithmetic outside zsh. For each one:

1. Describe the options: an emulation, an external tool (`awk`, `sed`), a design change, or keeping a newer dialect.
2. State the cost of each option: speed, readability, new dependencies.
3. Ask before choosing when the options differ in behaviour or dependencies. Without a way to ask, keep the source behaviour, choose the option with the fewest new dependencies and report the choice.

## Conversion

1. Write the result to a new file next to the source, unless the user asks for an in-place change. Name it for the target, for example `script.posix.sh`. Never rewrite the shebang of the source file itself without asking.
2. Set the shebang of the new file to the target.
3. Apply the target's strict mode and style rules.
4. Keep comments. Update comments that mention the old dialect.
5. Keep the command-line interface unchanged: options, output format, exit status.

## Verification

1. Run the target syntax check and the target linter (`references/tooling.md`).
2. Run the old and the new script with the same inputs where possible and compare output and exit status. Include an empty input, a name with spaces and a failure case.
3. If the target shell is not installed (for example bash 3.2 or zsh), say so and mark the result as not executed.

## Report

Give a table of changes:

| Line | Source construct | Target construct | Note |
|---|---|---|---|

Then list the behaviour differences that remain, the emulated constructs with their limits, and the checks that ran or could not run.
