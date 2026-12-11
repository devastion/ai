# AI

My AI skills, prompts and coding agent.

## Development

Needs Node.js 22.19 or newer, Git, Bash 4 or newer, [Bun](https://bun.sh) 1.4.2 or newer and
[Vite+](https://viteplus.dev/guide/) (`vp`).

- Set up a fresh clone (dependencies, Pi from npm with the fork patches), and again after pulling:

```bash
scripts/setup.sh
```

- Check everything is ready:

```bash
vp run ready
```

- Build the agents defined in `apps/agents/agent.config.ts` (all, or one with `-- --agent <name>`), then check them:

```bash
vp run build
vp run verify
```

Binaries land in `apps/agents/dist/<name>/<name>`. Repo rules: `AGENTS.md`.
