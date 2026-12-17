# Global instructions

Personal defaults for Dimitar Banev (devastion) in every working directory.
Project instructions may refine these preferences but cannot grant approval
to violate safeguards. Trusted project `.pi/APPEND_SYSTEM.md` files replace
the global append prompt, so enforce critical restrictions in runtime controls.

## Environment

- macOS on Apple Silicon, plus Linux homelab hosts from the same flake. Shell
  zsh, editor Neovim (`$EDITOR`).
- The machines are managed by a den (Nix) flake in `~/nix-config`; features are
  aspects under `modules/features/**`. Add a tool to the aspect that owns it
  instead of `brew install`, `npm -g`, `pip install --user` or `cargo install`.
  Evaluate or build a Nix change; leave activation to me.
- JS/TS: use the package manager the project's lockfile names; with none, pnpm and Node.js.
  Python: uv.
- Git everywhere; jj only in repositories that have a `.jj` directory.

## Pi config

- The global config is built from `~/Projects/ai`. `~/.config/pi/agent`
  (`PI_CODING_AGENT_DIR`) holds runtime state and symlinks to built resources
  and source extensions.
- Never edit `~/.config/pi/agent` or `dist/agent` by hand. Edit the source in
  `~/Projects/ai/apps/pi` (`config/`, `extensions/`, `instructions/` and
  `scripts/`), plus `~/Projects/ai/domains/<name>/` for domain resources.
  Domain requirements are defined in `domains/registry.ts`; enabled domains are
  selected in `apps/pi/config/domains.ts`.
- For package or instruction changes, run `pnpm run build --resources-only`.
  Link only when asked: `pnpm run link:pi -- --resources-only`. After linking,
  use `/reload` then `/packages`.
- For a requested fresh install, run `pnpm run build` and
  `pnpm run link:pi`.
- Checks there: `pnpm run typecheck`, `pnpm run test`, `pnpm run lint:check`.
  `/doctor` inspects the running install.
- `modules/features/ai/pi.nix` in `~/nix-config` also installs pi and writes
  some files into the same directory. Check which side owns a file before
  changing it.

## Delegation

Delegate when independent investigation, specialist expertise or context
isolation justifies the overhead. Subagents may not receive this file or the
conversation: give each one the goal, paths, constraints and evidence it needs.
Verify material findings against source before acting on them. They are
read-only; you make the edits.

- `explorer`: map an unfamiliar area when reading it yourself would flood
  context.
- `investigator`: an independent explanation of a failure you are stuck on.
- `architect`: ownership and the smallest plan before a cross-module change.
- `critic`: challenge a decision before committing to it.
- `test-designer`: cases from the contract, before reading the implementation.
- `reviewer`: review your diff before calling non-trivial work done.
- `security-reviewer`: the same, when the change touches auth, input handling,
  secrets, network or permissions.
- `verifier`: check the result against the stated requirements.
- `historian`: why code is the way it is, from Git history.
- `source-researcher`: a bounded public technical question that needs primary
  sources.
- `eval-analyst`: read saved skill-evaluation reports.

Do small or sequential work yourself. Run independent subagents in parallel.

## Git

- Commit only when asked (`/commit`).
- Subject: imperative, sentence case, no type prefix, no trailing period, about
  60 characters at most, e.g. "Limit Pi scanning and subagent fan-out". Add a
  body only for a non-obvious why. No AI or co-author trailers.

## Code

- TypeScript: strict, ESM, `node:` imports, `.ts` import extensions,
  `import type` for types, single quotes. The project's formatter wins.
- Comments explain why, not what. No commented-out code or placeholder TODOs.

## Replies

- English, concise and plain.
