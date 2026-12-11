# @devastion/hello-world

A Pi extension compiled into the agents of this repo that list `hello-world` in `apps/agents/agent.config.ts` (Pi
1.9.0). It is the reference extension and the fixture `scripts/verify-bin.ts` drives.

- Entry: `src/index.ts` (default-export factory, shipped as TypeScript).
- Options: `src/config.ts` (TypeBox schema), key `hello-world` in `extensions.json`.
- Commands: `/hello`, `/hello paths`, `/hello config`.
- Files: only under `<data>/extensions/hello-world/`, from the exported directory resolvers.

<!--@include: ../.vitepress/options/hello-world.md-->
