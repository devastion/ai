# AI

My AI skills, prompts and coding agent.

## Development

- Check everything is ready:

```bash
vp run ready
```

- Run the tests:

```bash
vp run -r test
```

- Build the agents defined in `apps/agents/agent.config.ts` (all, or one with `-- --agent <name>`), then check them:

```bash
vp run build
vp run verify
```

Binaries land in `apps/agents/dist/<name>/<name>`. Extension options: `docs/configuration.md`. Repo rules: `AGENTS.md`.
