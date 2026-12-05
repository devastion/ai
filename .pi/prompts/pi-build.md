---
description: Build and check the Pi-Bolt flake, fix hash mismatches and smoke-test the result
argument-hint: ""
---
Read the `pi-bolt` skill and its `references/nix.md`. Work from the workspace root. The compiled `pi-bolt` package is aarch64-darwin only.

1. Run `nix flake check`, then `nix build --no-link --print-out-paths .#pi-bolt`. Use the printed store path, not `./result`.
2. If the check or build fails only on a fixed-output hash mismatch for an expected pinned artifact, map the failing derivation to its pin. File-mode YAML is pinned in `flake.nix`; source, npm cache and runtime hashes are in `scripts/pi-bolt-release.json`. You may replace only the matching hash with the reported value, then rerun the failing check. If the artifact or failure is different, show the error, propose a fix, and stop for approval.
3. Run `<store-path>/bin/pi-bolt --version`, then run that binary's `doctor --offline` in a temporary directory with an empty `HOME` and `PI_CODING_AGENT_DIR`. Verify the compiled extensions against the staged manifest. The missing `pi-bin.hot` is expected.
4. Build `nix build --no-link --print-out-paths .#pi-bolt-config`. Verify the project-local `.pi` prompts, skills and agents are not in the runtime package.
5. Leave any existing result link and personal configuration untouched. Clean up only the temporary directory you created.

Show me: one line per step, pass or fail with details; any file changed and why.
