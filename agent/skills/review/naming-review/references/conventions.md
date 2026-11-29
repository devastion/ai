# Naming conventions

The repo's own rules and the existing code win over this list. Use it when the repo is silent.

## TypeScript

- `camelCase` for variables, functions and properties. `PascalCase` for types, classes and components. `UPPER_SNAKE` for true constants.
- No `I` prefix on interfaces. No type suffix on a value.
- Booleans read as predicates: `isReady`, `hasError`, `canRetry`.
- Files: `kebab-case.ts`, or the repo's existing style.

## Go

- `MixedCaps`, never underscores. Exported names start upper-case.
- Initialisms keep one case: `ID`, `URL`, `HTTPClient`.
- No stutter: `user.User` should be `user.Account` or similar. No `Get` prefix on getters.
- Short, lower-case package names, no plural, no `util`. Test files end in `_test.go`.

## Python

- PEP 8: `snake_case` for functions and variables, `PascalCase` for classes, `UPPER_SNAKE` for constants. Leading underscore for private names.
- Modules and packages: short `snake_case`.

## Rust

- RFC 430: `snake_case` for functions and variables, `UpperCamelCase` for types and traits, `SCREAMING_SNAKE` for constants.
- Conversions: `as_` is a cheap borrow, `to_` is an expensive copy, `into_` consumes. `is_` and `has_` for predicates. No `get_` prefix.

## Shell

- Locals and functions: `lower_snake`. Exported variables and constants: `UPPER_SNAKE`.
- Script files: `<verb>-<object>.sh`.

## Nix

- `camelCase` for attributes, options and let bindings. `kebab-case` for package and host names.
- Option names describe the setting, not the module.

## Files and directories

- The name tells what the file holds. It matches its main export or entry.
- One case style per directory. Mirror source paths in test paths.
- No `utils`, `misc`, `helpers`, `common` or `new` folders that collect unrelated code.
- Date file names as `YYYY-MM-DD`.
