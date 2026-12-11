# Branding is applied to each agent's build output, not to the fork

The fork keeps upstream's `piConfig`. `scripts/build-bin.ts` writes each agent's name, config directory and command into the `package.json` beside its binary, which Pi reads at startup in both runtimes. One fork can then serve several agents, and Pi-Bolt's build scripts (which drive the binary with `PI_CODING_AGENT_DIR`) keep working.

## Considered Options

- **A fork patch that writes the brand into `packages/coding-agent/package.json`** (`brand-config`, reverted 2026-12-11): it allowed only one brand per fork and broke Pi-Bolt's hot-page recording.
- **A hard-linked overlay of the fork per agent**: kept in reserve (`.agents/skills/build-and-verify/references/pi-bolt.md`) for a Pi-Bolt release that freezes `piConfig` into the prebuilt heap.
