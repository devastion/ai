---
name: build-and-verify
description: Build the agents with Pi-Bolt and run the binary checks; use after any change to the build, extensions, apps/agents/agent.config.ts or vendor/.
---

# Build and verify

Run it after any change to `scripts/`, `packages/`, `apps/agents/` (`agent.config.ts`, `scripts/`), `pnpm-workspace.yaml`
or `vendor/`.

1. Run everything:

   ```bash
   .agents/skills/build-and-verify/scripts/run.sh                  # every agent
   .agents/skills/build-and-verify/scripts/run.sh --skip-install
   .agents/skills/build-and-verify/scripts/run.sh --agent <name>   # only these agents (repeatable)
   ```

   `scripts/run.sh` does: preflight (tools, Node.js ≥ 22.19, submodules at the recorded commits, a fork build if
   `vendor/pi/packages/coding-agent/dist` is missing), `vp install --frozen-lockfile`, the agents step (resolves
   `apps/agents/agent.config.ts`; stock Bun when an agent has `runtime: "pi"`), `vp run check`, `scripts/build-bin.sh`,
   `scripts/verify-bin.sh`. From the repo root the last two are also `vp run build` and `vp run verify`
   (`vp run build -- --agent <name>`).

2. Read the output. Each step prints `==> <step>`; logs are in `.stage/logs/<step>.log`. `scripts/verify-bin.sh` prints
   `== <agent> (<runtime>)` and one `PASS`/`FAIL`/`SKIP` line per check:
   - runtime: `pi-bolt` must report `image registered: true`; `pi` (stock Bun) must run without an AOT image;
   - branding (`--help`, the output `package.json`), the bundled settings layer, `extensions.schema.json`;
   - with `hello-world` shipped: the XDG matrix, `/hello`, permissions, the `extensions.json` layers and trust, warnings,
     `/hello config` sources, live reload over RPC. An agent without `hello-world` gets `SKIP` for these.
3. On failure, `scripts/run.sh` prints the failing step, the last 40 lines of its log (plus
   `vendor/pi-bolt/.work/prepare-pi.log` for the build) and the matching entries of `references/troubleshooting.md`.
   Triage:
   1. Apply the matching entry's fix.
   2. No match: read `references/troubleshooting.md` and `references/pi-bolt.md`, then the Pi-Bolt docs they point to.
   3. Rerun from the failed step: `scripts/build-bin.sh --agent <name>` or `scripts/verify-bin.sh --agent <name>`.
   4. Do not weaken a check, or change an agent's `runtime` to get past a failure, without the user's approval.
4. Check startup by hand when a change touches extensions: run `apps/agents/dist/<name>/<name>` and look for the
   extension in the startup list.

## Checklist

- [ ] `scripts/run.sh` ends with `==> all steps passed`
- [ ] Every `scripts/verify-bin.sh` line is `PASS` (or an expected `SKIP`)
- [ ] `git -C vendor/pi status --porcelain` unchanged by the build (`scripts/build-bin.sh` checks it)
- [ ] New troubleshooting knowledge added to `references/troubleshooting.md` (with a `Match:` pattern)
