# AI workspace

`@devastion/ai` is a pnpm workspace holding a personal AI vault: skills,
prompts and agents grouped into domains, their validation, and a harness that
evaluates skills by running the `agent` CLI headless. The agent itself (the pi
application and its extensions) lives in the separate `agent` repository.

[Set up the workspace or preview these docs →](./getting-started.md)

## Where to make changes

| To change                                 | Start here                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Skills, prompts and agents for one domain | `domains/<name>/`                                                                                            |
| Resource registry and discovery           | `packages/resources/` (discovery and validation); `domains/registry.ts` (domain dependencies and activation) |
| Skill evaluation CLI and engine           | `apps/evals/` and `packages/evals/`                                                                          |

## Resource dependencies

Check `requires` and `enabledDomains` in `domains/registry.ts` before disabling a domain. For example, `testing` requires `code` and `git`, while `debugging` also includes `testing`.

## Documentation map

| Page                                    | Covers                                  |
| --------------------------------------- | --------------------------------------- |
| [Getting started](./getting-started.md) | Installing, checking and previewing     |
| [Repository](./repository.md)           | Workspace layout, tooling and checks    |
| [Domains](./domains.md)                 | Resource registry and formats           |
| [Domain catalog](./catalog.md)          | What each domain bundle contains        |
| [Skill evaluations](./evals.md)         | The evaluation harness and `agent` runs |
