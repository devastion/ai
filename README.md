# AI

My AI skills, prompts and coding agent.

## Development

Needs Node.js 22.19 or newer, npm, Git, Bash 4 or newer and [Vite+](https://viteplus.dev/guide/) (`vp`).

- Set up a fresh clone (submodules, dependencies, Pi fork build), and again after pulling:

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

Binaries land in `apps/agents/dist/<name>/<name>`. Extension options: `docs/configuration.md`. Repo rules: `AGENTS.md`.
