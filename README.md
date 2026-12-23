# ai

Dimitar's Personal Resources (skills, prompts, Roles and instructions) and
the `ai` CLI that checks, evaluates and builds them for every Harness: Claude
Code, Codex and the Agent. The Agent itself lives in the `agent` repository;
Nix installs everything (`nix-systems`).

## Concepts

- **Personal Resource**: a skill, prompt, Role, instruction or plugin written
  to work across Harnesses. Nothing here is Harness-specific code.
- **Harness**: a coding-agent host the resources are installed into: Claude
  Code, Codex or the Agent.
- **Domain**: a subject area (`code`, `testing`, `writing`, …) and the unit
  resources are written in. Each Domain lives in `domains/<name>/`.
- **Role**: a named subagent definition: instructions plus the tools, skills
  and effort it runs with.
- **Dev checkout**: a working copy of this repository that the Harnesses read
  instead of the pinned flake input, so edits show up without a rebuild.

## Domains

```text
domains/<name>/
  skills/<name>/SKILL.md       # plus evals/evals.json and evals/triggers.json
  prompts/<name>.md
  agents/<name>.md             # Roles
```

`domains/registry.ts` lists every Domain and what it `requires`. A Domain
brings its `requires` with it. Which Domains a machine uses is chosen in
`nix-systems`, never here. Resource names are unique per kind.
[`domains/catalog.md`](domains/catalog.md) lists what each Domain contains;
a test keeps it in step with the registry and the files.

To add a Domain, run `pnpm ai new domain <name>` (it adds a registry entry),
then fill in its `requires` and its section in the catalog.

## Commands

Run `pnpm ai <command>` in the repository, or `ai <command>` where Nix put
the CLI on `PATH`. `ai --help` lists them.

The packaged `ai` acts on its own read-only copy in the Nix store, so it
cannot run `ai build` or `ai new`, and `ai doctor`'s `dist/` line describes
that copy. Run those with `pnpm ai` in the checkout.

| Command                                                     | Does                                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai check`                                                  | Validates resources, frontmatter and `requires`; prints a gap report per Harness (what `ai build` skips or reduces). Gaps never fail.                                                                                         |
| `ai build [--watch] [domain...]`                            | Writes `dist/pi` (one pi package; named Domains plus their `requires`, else all), `dist/marketplace` (a Claude/Codex plugin per Domain) and `dist/codex` (Role TOML and prompts). `--watch` rebuilds when `domains/` changes. |
| `ai new <domain\|skill\|prompt\|role> <name> [--domain d]`  | Scaffolds a resource that passes `ai check`. Never overwrites.                                                                                                                                                                |
| `ai eval <run\|triggers\|improve\|report\|compare\|matrix>` | Runs skill evaluations through the `agent` CLI (`AGENT_BIN`). Runs spend model tokens; `ai eval --help` has the flags. Results go to `packages/evals/results/` (ignored; keep private).                                       |
| `ai doctor`                                                 | Shows per Harness (Agent, Claude, Codex) whether each installed link or marketplace reads the pinned build or the Dev checkout, which ai plugins are enabled, and whether `dist/` is older than `domains/` or the build code. |

## Delivery and the Dev checkout

The flake exports packages `ai` (the CLI), and `pi`, `marketplace` and
`codex`, the outputs of one `ai build`, plus the `instructions/` files. `nix-systems`
installs them through its `ai-resources` aspect:

- `ai.domains = [ "code" "git" ]` builds the pinned `pi` package with those
  Domains and their `requires` (default: every Domain).
- `ai.live = true` turns the Dev checkout on: the Agent reads `dist/pi` and
  `instructions/` from `ai.checkout` (default `~/github/ai`) through
  out-of-store links, and `ai.domains` is ignored.

With the Dev checkout on, run `pnpm ai build --watch` while editing, and
`pnpm ai doctor` to confirm what each Harness reads.

## Development

Requires Node.js and pnpm at the versions pinned in `package.json`.

```sh
pnpm install
pnpm run typecheck
pnpm test
pnpm run lint:check   # ai check, Oxlint, oxfmt
pnpm run knip
nix flake check
```

After changing dependencies, update the `pnpmDeps` hash in `nix/package.nix`.
`dist/` is generated; never edit it.
