---
description: Upgrade pi or pi-bolt to a new version and fix what breaks in this repo
argument-hint: "<pi or pi-bolt version>"
---
<version>$1</version>

If <version> is empty, ask me for the target version and stop.

1. From the workspace root, compare installed `pi-bolt --version` with `scripts/pi-bolt-release.json` (Pi-Bolt version, commit and hashes), `pnpm-lock.yaml` (Pi packages), and `agent/config.ts` (`piBolt.packages` forks). Treat `pi-version` skill metadata as a documented API baseline, not a dependency pin.
2. Run the `researcher` subagent and wait for it: the changelog from current to <version>, covering breaking changes to the extension API, events, settings keys, resource discovery, the package manifest and `pi-bolt compile`.
3. Map each change to our usages with `rg` across `agent/extensions/`, `agent/packages/lib/`, `agent/settings.ts`, `.pi/skills/`, `.pi/prompts/` and `nix/`.
4. Show an impact table (change, where it hits, fix) and ask "Upgrade with these fixes?" and stop until I answer.
5. On approval: update the pins, run the `implementer` subagent with the fixes, then the `verifier` subagent. For a pi-bolt bump, follow `/pi-build` for the fixed-output hashes. Update skill version claims after verifying the affected API against the new version.

Show me: from and to versions, breaking changes and where they hit, changes made, verification, anything I need to test by hand. Never commit.
