---
name: build-and-verify
description: Build the agents and run the binary checks; use after any change to scripts/, packages/, apps/agents/, patches/ or pnpm-workspace.yaml.
---

# Build and verify

1. Run everything:

   ```bash
   .agents/skills/build-and-verify/scripts/run.sh                  # every agent
   .agents/skills/build-and-verify/scripts/run.sh --skip-install
   .agents/skills/build-and-verify/scripts/run.sh --agent <name>   # only these agents (repeatable)
   ```

   `scripts/run.sh` does: preflight (tools including stock Bun, Node.js ≥ 22.19), `vp install --frozen-lockfile` (which
   applies the fork patches), the agents step (resolves `apps/agents/agent.config.ts`), `vp run check`,
   `scripts/build-bin.ts`, `scripts/verify-bin.ts`. From the repo root the last two are also `vp run build` and `vp run verify`
   (`vp run build -- --agent <name>`).

2. Read the output. Each step prints `==> <step>`; logs are in `.stage/logs/<step>.log`. `scripts/verify-bin.ts` prints
   `== <agent>` and one `PASS`/`FAIL`/`SKIP` line per check:
   - `--version` runs;
   - branding (`--help`, the output `package.json`), the bundled settings layer, `extensions.schema.json`;
   - with `hello-world` shipped: the XDG matrix, `/hello`, permissions, the `extensions.json` layers and trust, warnings,
     `/hello config` sources, live reload over RPC. An agent without `hello-world` gets `SKIP` for these.
3. On failure, `scripts/run.sh` prints the failing step, the last 40 lines of its log and the matching entries of
   `references/troubleshooting.md`.
   Triage:
   1. Apply the matching entry's fix.
   2. No match: read `references/troubleshooting.md`, then Pi's docs (`node_modules/@earendil-works/pi-coding-agent/docs/`).
   3. Rerun from the failed step: `scripts/build-bin.ts --agent <name>` or `scripts/verify-bin.ts --agent <name>`.
   4. Keep every check as strict as it is unless the user approves a change.
4. Check startup by hand when a change touches extensions: run `apps/agents/dist/<name>/<name>` and look for the
   extension in the startup list.

## Checklist

- [ ] `scripts/run.sh` ends with `==> all steps passed`
- [ ] Every `scripts/verify-bin.ts` line is `PASS` (or an expected `SKIP`)
- [ ] New troubleshooting knowledge added to `references/troubleshooting.md` (with a `Match:` pattern)
