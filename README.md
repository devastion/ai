# TypeScript template

Node (latest in nixpkgs), pnpm, strict ESM TypeScript 7, Vitest, oxfmt and oxlint.

```sh
direnv allow
pnpm install
pnpm run check
```

## Scripts

| Script | Action |
| --- | --- |
| `build` | Compile `agent/` to `dist/` with `tsconfig.build.json` |
| `typecheck` | Type-check sources, tests and config files |
| `test` | Run Vitest once |
| `lint` / `lint:fix` | Run oxlint with type-aware rules and type checking |
| `format` / `format:check` | Run oxfmt |
| `fetch-schemas` | Fetch the pi and pi-fff JSON Schemas into `agent/_schemas/*.schema.json`, then write TypeScript types to `agent/types/` |
| `fix` | Run `lint:fix`, then `format` |
| `check` | Run `format:check`, `lint`, `typecheck` and `test` |

## TypeScript configuration

| File | Purpose |
| --- | --- |
| `tsconfig.strict.json` | Shared strict compiler options |
| `tsconfig.json` | Editor and `typecheck`: all files, no emit |
| `tsconfig.build.json` | `build`: `agent/` without tests, emits to `dist/` |

## Editor

TypeScript 7 has no `tsserver`. Use its built-in language server: `npx tsc --lsp --stdio`.
