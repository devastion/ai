# Locate focuses

Four focuses share this file: `locate`, `usage`, `commands`, `config`. Use the section that matches the prompt.

## locate

Locate the implementation of the target.

1. Return the relevant files, symbols and entry points.
2. Explain how they relate to each other.

## usage

Find all usages of the target symbol, and the breaking-change risk.

1. Check static references and dynamic references, such as string lookups and configuration.
2. Identify direct callers and indirect dependents.
3. List the changes that would break them if the symbol is modified.

## commands

Default target: this project.

Find and verify the project commands.

1. Inspect the available project commands and scripts.
2. Identify how to build, run, test, lint, format and develop the project locally.
3. Prefer the commands that `AGENTS.md` names, then the task runner: `Makefile`, `justfile`, `package.json` scripts.
4. Verify each command with a help flag or dry run where possible.
5. Return only verified commands.
6. If you cannot run commands, list each command as unverified with its source `path:line`.

## config

Default target: this project.

Explain the configuration of the target.

1. Identify the defaults, overrides, precedence, environment variables and validation.
2. Flag conflicting and obsolete settings.
3. Do not expose secret values. Name the variable or key only.
