# Extension patterns

Extensions replace Claude Code hooks and permissions in pi. Pi has no permission prompts, so guard extensions come first.

## Where extensions live

- Project: `.pi/extensions/<name>.ts`. Loads after the user trusts the project.
- Global: `~/.pi/agent/extensions/<name>.ts`.
- Test one file: `pi -e ./file.ts`. Reload after edits: `/reload`.

Extensions run with full process permissions.

## API facts used by these recipes

- Factory: `export default function (pi: ExtensionAPI) { ... }`, imported from `@earendil-works/pi-coding-agent`.
- `pi.on("tool_call", (event, ctx) => ...)`: return `{ block: true, reason }` to block. `isToolCallEventType("bash", event)` narrows to bash, with `event.input.command`.
- `write` and `edit` calls carry the target in `event.input.path`.
- `pi.on("tool_result", ...)`: fields include `toolName`, `input`, `content`, `isError`. Return `{ content }` to change the result.
- `pi.exec(command, args, { timeout })` returns `{ stdout, stderr, code, killed, truncated }`.
- `ctx.cwd`, `ctx.hasUI` (false in print and JSON mode), `ctx.ui.confirm(title, message)`, `ctx.ui.notify(text, "info" | "warning" | "error")`.

## Recipes

### guard-bash (template)

Asks before bash commands that are hard to undo: recursive delete, force push, `git reset --hard`, `DROP TABLE`, pipe-to-shell, `sudo`, publish, global installs, `terraform apply`, `kubectl delete`. Blocks them when there is no UI.

Recommend for every project. Apply with `/setup apply guard-bash`.

### protect-paths (template)

Blocks `write` and `edit` on detected lockfiles, `.env*` (except `.example`/`.sample`/`.template`), key files, and `.git/`.

Signal: lockfiles or secret files present. Apply with `/setup apply protect-paths`.

### format-on-edit (template)

After a successful `write` or `edit`, runs the formatter for that file type and tells the model to re-read the file. That keeps the next `edit` from failing on stale text.

| Formatter | Command |
|---|---|
| Prettier | `npx --no prettier --write <file>` |
| Biome (when Prettier is absent) | `npx --no biome format --write <file>` |
| Ruff | `ruff format <file>` |
| Black (when Ruff is absent) | `black --quiet <file>` |
| gofmt | `gofmt -w <file>` |
| rustfmt | `cargo fmt -- <file>` |

Signal: formatter configured. Apply with `/setup apply format-on-edit`.

### check-on-agent-end (recipe, no template)

Runs the type checker or linter once when the agent finishes, instead of after every edit.

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("agent_end", async (_event, ctx) => {
    const result = await pi.exec("npx", ["--no", "tsc", "--noEmit"], { timeout: 120_000 });
    if (result.code !== 0 && ctx.hasUI) {
      ctx.ui.notify(`Type check failed:\n${result.stdout.slice(0, 2000)}`, "warning");
    }
  });
}
```

Swap the command for the project's checker (`uv run mypy .`, `go vet ./...`, `cargo clippy`). Signal: type checker or linter configured and the check takes more than a few seconds per run.

Sending the failure back to the model (`pi.sendUserMessage(..., { deliverAs: "followUp" })`) starts another turn. Add a retry limit so a check that keeps failing cannot loop.

## When not to recommend an extension

- A rule the model follows from `AGENTS.md` without enforcement (style preferences, naming).
- A check that already runs in a pre-commit hook the agent triggers anyway.
- A per-edit check slower than a few seconds. Use `agent_end` instead.
