# Prompts and context (pi 1.7.0)

Covers prompt templates (`/name`), context files (`AGENTS.md`) and system prompt overrides. Start a template from `templates/prompt.md`.

## Prompt templates

### Locations
- `~/.pi/agent/prompts/` (only direct `.md` children), the project prompts directory (after trust), an explicit path, or a package.
- The file name without `.md` becomes the command: `review.md` → `/review`.

### Format

```markdown
---
description: Review staged git changes
argument-hint: "[focus]"
---
Review the staged changes. Focus on ${1:-correctness, security, and error handling}.
```

- `description` is shown in completion. Without one, pi uses the first non-empty line.
- `argument-hint`: `<required>`, `[optional]`.

### Placeholders

| Syntax | Result |
|---|---|
| `$1`, `$2`, … | One positional argument |
| `$@` / `$ARGUMENTS` | All arguments, joined with spaces |
| `${1:-default}` | First argument, or the default |
| `${@:-default}` | All arguments, or the default |
| `${@:N}` | Arguments from position N |
| `${@:N:L}` | L arguments from position N |

- Arguments use shell-like quoting: `/review "API compatibility"` passes one argument.
- `{{name}}` is not a placeholder. Do not use it.

### Expansion order
1. Extension commands with the same name win.
2. Extensions see the raw text in the `input` event and can transform or handle it.
3. Pi expands the template; the result reaches the agent.

Calling `pi.sendUserMessage("/name args", { expandPromptTemplates: true })` from an extension also expands templates.

### Writing rules
- One workflow per template. Name the output shape explicitly ("Output: a numbered list of findings, ordered blocking → should-fix → nit").
- Wrap user-supplied content in tags so it is read as data: `<task>$@</task>`, `<diff>…</diff>`, `<error>$1</error>`.
- Have the template invoke subagents or skills by name rather than duplicating their instructions.
- Say whether the template may modify files. Read-only templates should say so.

## Context files (AGENTS.md)

- Files: `AGENTS.md` or `CLAUDE.md`.
- Load order: global `~/.pi/agent/AGENTS.md`, then each parent directory down to the cwd. All matches are concatenated. Disable with `--no-context-files` / `-nc`.
- They're loaded on every turn and cost tokens every turn. Keep them to rules that apply to every task: commands (build, test, lint), architecture map, conventions, forbidden actions, approval rules.
- Move task-specific knowledge into skills, and path-specific rules into a scoped-rules extension.
- Use Markdown headings and lists. Don't wrap the whole file in XML.

## System prompt overrides

- `SYSTEM.md` replaces the default system prompt; `APPEND_SYSTEM.md` appends to it. Each can be project-level (`.pi/`) or global (`~/.pi/agent/`).
- CLI equivalents: `--system-prompt <text>`, `--append-system-prompt <text>`.
- Prefer `APPEND_SYSTEM.md`. Replacing the default may drop pi's built-in tool and skill guidance (unverified), so check `ctx.getSystemPrompt()` after switching.
- To change the prompt dynamically, use an extension's `before_agent_start` handler (returns `{ systemPrompt }`); see `extension.md`.

## Verify
- Run `/reload`, type `/name` and check that the completion shows `description` and `argument-hint`.
- Run it once with and once without optional arguments to check the defaults.
