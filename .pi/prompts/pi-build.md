---
description: Build and check the pi-bolt flake, fix hash mismatches and smoke-test the result
argument-hint: ""
---
Read the `pi-bolt` skill and its `references/nix.md`. The flake builds `pi-bolt` on aarch64-darwin only.

1. Run `nix flake check`, then `nix build .#pi-bolt -L`.
2. If the build fails only on a fixed-output hash mismatch (`got: sha256-…`), replace that one `hash =` line with the printed value and rebuild. You may make this edit without asking. The sites are `flake.nix` (`yaml`) and `nix/pi-bolt.nix` (source, npm dependencies, runtime). Any other failure: show the error, propose a fix, ask "Apply this fix?" and stop.
3. Run `./result/bin/pi-bolt --version`. Then run `pi-bolt doctor` with an empty temporary `HOME` and `PI_CODING_AGENT_DIR`, and check that every extension in `agent/extensions/` shows as `builtin:<name>`. The missing `pi-bin.hot` is expected.
4. Build `.#pi-bolt-config` and check that nothing from `.pi/prompts/` is in it.
5. Never touch my real home directory or `~/.pi`. Delete the temporary directory and `result` at the end.

Show me: one line per step, pass or fail with details; any file changed and why.
