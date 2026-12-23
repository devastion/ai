# AGENTS.md

Project rules for this repository. `README.md` explains the concepts and
delivery; personal defaults live in the global instructions, not here.

## Layout

- `domains/<name>`: skills, prompts and agents. `domains/registry.ts` lists
  each domain's `requires`; machines choose domains in `nix-systems`.
- `apps/ai`: the `ai` CLI (`pnpm ai --help`), including `ai eval`. Add a
  subcommand as an entry in `commands` in `apps/ai/cli.ts`.
- `packages/*`: the workspaces behind it (`evals`, `resources`). Evals run the `agent` CLI (`AGENT_BIN`); the agent
  and its extensions live in the `agent` repository.
- `instructions/`: Dimitar's `AGENTS.md` and `APPEND_SYSTEM.md` (personal
  rules on top of the Agent's default working rules), exported by the flake.
- `flake.nix`, `nix/`: packages `ai` (the CLI), and `pi` (override `domains`
  for a subset), `marketplace` and `codex`: the outputs of one `ai build`. Change
  dependencies, then update the `pnpmDeps` hash in `nix/package.nix`.
- `domains/catalog.md`: what each Domain contains. A test fails until a new
  resource or `requires` change is listed there.
- `dist/`, `packages/evals/results/`: generated output. Never edit them.

## Commands

- Install: `pnpm install` (lockfile: `pnpm-lock.yaml`).
- Build: `pnpm ai build [domain...]` writes `dist/pi`, one pi package with
  `skills/`, `prompts/` and `agents/` (Roles). Named Domains add their
  `requires`; no names builds every Domain. It also writes
  `dist/marketplace`, a Claude/Codex marketplace with one plugin per Domain
  (always every Domain): skills, prompts as Claude commands, Roles as Claude
  agents. Role tools with no Claude name are dropped and printed. It also
  writes `dist/codex`: `agents/*.toml` (Roles; Roles without writing or
  network tools get `sandbox_mode = "read-only"`) and `prompts/*.md` for
  `~/.codex/prompts`. `--watch` rebuilds when `domains/` changes.
- Scaffold: `pnpm ai new <domain|skill|prompt|role> <name> [--domain <domain>]`
  writes a resource that passes `ai check`; it never overwrites one.
- Doctor: `pnpm ai doctor` shows, per Harness, whether each link or
  marketplace Home Manager installs reads the pinned build or this checkout
  (live), and whether `dist/` is older than `domains/` or `apps/ai/*.ts`.
  Only a broken link exits non-zero. The packaged `ai` cannot build, scaffold
  or check this checkout's `dist/`; use `pnpm ai` here.
- Add a Harness: a build target in `apps/ai/build-<harness>.ts`, called from
  `buildDist` in `apps/ai/dist.ts`; its gaps in `apps/ai/gaps.ts`
  (`gapHarnesses` and `findHarnessGaps`); its installed paths in
  `doctoredHarnesses` in `apps/ai/doctor.ts`, with tests beside each; a
  `dist/<target>` entry in `targets` in `apps/ai/doctor.ts` and an output in
  `nix/dist.nix` and `flake.nix`; the delivery in `nix-systems`'
  `ai-resources` aspect; and the Harness in `README.md` and here.
- Check: `pnpm ai check` fails on invalid resources (a Role needs `effort`,
  and `tools` and `skills` as YAML lists, `[]` when empty) and prints a gap report
  per Harness (what `ai build` skips or reduces). Gaps are never errors.
- Checks before reporting success: `pnpm run typecheck`, `pnpm test`,
  `pnpm run lint:check` (runs `pnpm ai check`).
- Also run `pnpm run knip` after removing code or dependencies.
- Nix: `nix flake check`, and `nixfmt` on changed Nix files.

## Rules

- TypeScript: strict, ESM, `node:` imports, `.ts` import extensions,
  `import type` for types, no enums, namespaces or parameter properties.
- Skills: a folder with `SKILL.md` (frontmatter `name` and `description` only),
  `evals/evals.json` and `evals/triggers.json`. Quote descriptions that contain
  `: `.
- Gate results come from the agent's tool results. Do not record a check as passed
  from model text.
- Issue runs have no web or MCP tools. Keep fetched content out of them.
- Do not commit, push or change Git history unless asked.
