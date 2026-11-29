# AGENTS.md

TypeScript 7 on Node 26, ESM, npm. The Nix dev shell in `flake.nix` provides Node; npm provides
every other tool. Script list: `package.json` and `README.md`.

## Verify

Run `npm run check` after every change. Done when it exits 0.
Run `npm run fix` first to apply automatic lint fixes and formatting.

## Code conventions

- Node runs `.ts` files directly through type stripping. Write only erasable TypeScript:
  use union types and `as const` objects in place of `enum`, `namespace` and constructor
  parameter properties (`erasableSyntaxOnly`).
- Import relative files with the `.ts` extension (`./agents.ts`). `build` rewrites it to `.js`.
- Import Node built-ins with the `node:` prefix.
- Use named exports. Default exports are for `*.config.ts` files only.
- Declare functions with `function` and give exported functions explicit return types.
- Type imports go in a separate `import type` statement.
- Put tests next to the code as `*.test.ts`, inside a `describe` block, using `it`.

## Lint and types

oxlint runs with type-aware rules and type checking, nearly every category at `error`.
Fix the code to satisfy a rule. When a rule is wrong for a case, disable it for one line with
`// oxlint-disable-next-line <rule> -- <reason>`, naming the rule and the reason.
Change `oxlint.config.ts` only when the user asks.

| File | Scope |
| --- | --- |
| `tsconfig.strict.json` | Shared compiler options; edit this one for option changes |
| `tsconfig.json` | `typecheck` and the editor: sources, tests, config files; no emit |
| `tsconfig.build.json` | `build`: `agent/` without tests into `dist/` |

## Tooling

- TypeScript 7 ships no `tsserver`. Its language server is `npx tsc --lsp --stdio`.
- Add CLI tools to the `devShells.default` packages in `flake.nix`, or to
  `devDependencies` for npm tools. Keep tools project-local.
- Commit `package-lock.json` and `flake.lock` once they exist.
- oxfmt formats code and JSON; it skips Markdown.
