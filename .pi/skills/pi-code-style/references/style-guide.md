# Harness style guide: skills, prompts, agents, extensions, packages

Targets pi 1.7.0 and the pi-subagents package. Apply it to every file you create or change in the harness repo. Items marked **VERIFY** must be confirmed against the installed version before you rely on them.

Precedence: an explicit instruction in the current task > the repo's `AGENTS.md` > this guide > general habits. Blocks marked **Repo override** record where this repo's `AGENTS.md` differs from the generic guide; the override wins.

Contents: 1 Rules for every kind · 2 Skills · 3 Prompt templates · 4 Agents · 5 Extensions · 6 Packages · 7 Review order.

## 1. Rules for every kind

### 1.1 Choose the right kind

| If the behaviour… | Build a… |
| --- | --- |
| must run every time, or needs code | extension |
| needs a clean context, or should return only a summary | agent |
| is knowledge the model needs only for some tasks | skill |
| is a workflow you start yourself | prompt template |
| is true for every task | line in `AGENTS.md` |
| wraps an external service that has an MCP server | `mcp.json` entry or `pi.registerMcpServer()` |
| must be versioned, shared or installed elsewhere | package |

Choose the lightest option that works. Never duplicate content across kinds. A template names the agent; the agent preloads the skill; the skill holds the knowledge. Link instead of copying.

### 1.2 Writing for models

- Write direct, imperative instructions: "Run the tests first", not "It is a good idea to run the tests".
- Give the reason when a rule is not obvious, in one clause: "Read logs with `rg`, because full logs flood the context."
- Say what to do, not only what to avoid.
- Use calm wording. No `CRITICAL`, `MUST`, `NEVER` in capitals, or exclamation marks: they make models apply rules too rigidly.
- No filler: no "You are an expert", "be helpful", "be accurate", "think step by step".
- Use Markdown headings and lists for structure. Use XML tags only around inputs (`<task>$@</task>`) and around output formats the model must reproduce exactly.
- One example beats a paragraph of description. Give 2–3 varied examples when format matters.
- Mark facts you could not confirm with **VERIFY**, and list open questions at the end instead of guessing.

### 1.3 Files

- UTF-8, LF line endings, one trailing newline, no trailing spaces.
- Markdown: ATX headings (`#`), `-` for bullets, fenced code blocks with a language tag. Do not hard-wrap prose.
- Code identifiers, paths, commands, tool names and setting keys always in backticks.
- Paths in docs are repo-relative (`agent/skills/code/bug-fix/`), never absolute or user-specific.
- Dates: `YYYY-MM-DD` in files and data.
- Never write secrets, tokens, hostnames of private machines or personal data into any file. Read secrets from environment variables and name the variable.

### 1.4 Naming and frontmatter case

See [naming.md](naming.md). Follow the consumer's case for keys and never mix cases in one file.

## 2. Skills

### 2.1 Location

- Skills for this repo's users: `agent/skills/<domain>/<name>/skill.ts` (generated `SKILL.md`) plus optional `references/`, `templates/`, `scripts/`, `assets/`. Nothing else at the skill root.
- Skills for working on this repo: `.pi/skills/<name>/SKILL.md`, hand-written.

> **Repo override.** There is no `agent/_archive/`. Remove a skill by deleting it and its registry entry: git keeps the history.

### 2.2 Frontmatter

```yaml
---
name: bug-fix
description: Finds and fixes the root cause of a failure and proves the fix with a regression test. Use when the user asks to debug a failure or fix a problem.
---
```

- Only `name`, `description`, and `disable-model-invocation: true` when the skill must run only through `/skill:<name>`.
- `description` ≤ 1024 chars, in two parts: what it does (starting with a verb), then `Use when …` with concrete trigger phrases, file types and situations. Name likely near-misses: "To only remove complexity, use `code-simplify`."
- The description is always in context and decides whether the skill is ever read. Spend the words there, not in the body's introduction.

### 2.3 Body

- At most ~150 lines. Move detail to `references/` and link each file with its condition: `Read references/node.md when the bug is in Node code.`
- Order: `# <Title>` and one sentence on the goal; then `## Steps` (numbered) or `## Rules` (bulleted); task-specific sections; then how the agent checks its own result, as commands or observable criteria.
- Hold knowledge for one kind of task. Rules that apply to every task belong in `AGENTS.md`.
- Leave out what the model already knows. Keep what it gets wrong or cannot know: project conventions, version-specific APIs, exact commands, pitfalls.
- Reference other skills by name. Never copy their content.

> **Repo override.** Generated skills use `skillDoc` (`agent/config.ts`). Its fixed section order is `Defaults`, `Workflow`, `Validation`, `Gotchas`, `Pointers`, after the intro and any free-form `sections`. `Validation` is the "check your own result" section.

### 2.4 Scripts

- Node `.ts` run directly with type stripping, or POSIX `sh`. Import only `node:*` modules. No dependencies beyond what the task already needs.
- Shell scripts: shebang `#!/bin/sh`, executable, `set -eu`. Node scripts: write erasable TypeScript and import siblings with `.ts`.
- `--help` prints usage and exits 0.
- Print only what the model needs: failures, counts, summaries. Exit non-zero on failure.
- Never install, download, publish, push or modify files outside the paths given as arguments.
- Take paths as arguments. Never assume the current directory beyond the repo root.

> **Repo override.** Skill scripts never import `@devastion/pi-lib` or vitest, so a skill stays portable. Tests are `*.test.ts` using `node:test`, run by `pnpm run test:skills`.

### 2.5 Templates and assets

- `templates/` hold files the agent copies and fills in. Placeholders use `__TOKEN__`; `grep -rn "__[A-Z_]*__"` over generated output must find nothing.
- `assets/` hold static files used as they are.

### 2.6 Checklist

- [ ] `name` equals the directory and is unique across all domains.
- [ ] `description` has what + `Use when …` with real trigger phrases.
- [ ] Body ≤ ~150 lines. Every reference is linked with its condition. It ends with a check of the result.
- [ ] `pnpm run transpile` succeeds (generated skills) and no `__TOKEN__` remains.
- [ ] A prompt that should match, without naming the skill, makes the model read it. A near-miss does not.

## 3. Prompt templates

### 3.1 Location

- The command is `/<name>`, so names are unique across domains. They must not collide with pi built-ins or extension commands (extension commands win).

> **Repo override.** Author `agent/prompts/<domain>/<name>.ts`, register it in `agent/registry.ts`, run `pnpm run transpile`. Output is flat: `dist/prompts/<name>.md`. See [generating.md](generating.md).

### 3.2 Frontmatter

```yaml
---
description: Review the branch or a diff, with an optional focus
argument-hint: '[base] [focus: api|names|sql|edge-cases|races|regressions|second-opinion]'
---
```

- Only `description` (one line, starting with a verb) and `argument-hint` (`<required>`, `[optional]`, focus values listed).

### 3.3 Body

- At most ~25 lines of direct instructions to the main agent.
- Placeholders are pi's: `$1`, `$@`, `${1:-default}`, `${@:2}`. Never `{{name}}`.
- Wrap every argument in a tag so it is read as data: `<task>$@</task>`, `<base>${1:-main}</base>`.
- Required argument empty → `If <task> is empty, ask me for the task and stop.`
- Name agents explicitly: run the `reviewer` subagent with the `Agent` tool. Use one wording for starting and awaiting agents.
- State file access: read-only templates contain `Don't modify files.`. Writing templates say which files they may change.
- State every approval stop: `Ask "Apply this fix?" and stop until I answer.`
- Agent returns `<status>blocked</status>` → show the reason and stop. Never work around it.
- End with the output to show the user: a one-line outcome, the key sections condensed (never the raw `<result>` block), and the next step, as a question when it needs approval.

### 3.4 Example

```markdown
---
description: Reproduce and diagnose an error, then stop before fixing
argument-hint: '<symptom>'
---

<symptom>$@</symptom>

If <symptom> is empty, ask me for the error or failing test and stop.

Run the `debugger` subagent with the symptom. Don't modify files.

If it returns `<status>blocked</status>`, show the reason and stop.

Show me:

- one line: the root cause, or that it could not reproduce;
- reproduction, root cause with `path:line` evidence, ruled-out hypotheses, proposed fix, confidence;
- then ask "Apply this fix?" and stop. On approval, apply it and rerun the reproduction.
```

### 3.5 Checklist

- [ ] Name unique; no collision in `/` completion.
- [ ] Only `description` and `argument-hint`.
- [ ] Every argument tagged. Every required argument has ask-and-stop.
- [ ] File access and every approval stop stated.
- [ ] Ends with the output shape.

## 4. Agents (pi-subagents)

### 4.1 Location

- Frontmatter `name` equals the file name.

> **Repo override.** Author `agent/agents/<domain>/<name>.ts` with `agentDoc` (`agent/config.ts`), register it in `agent/registry.ts`, run `pnpm run transpile`. Output: `dist/agents/<name>.md`. This repo pins forks of the subagent package through `piBolt.packages` in `agent/config.ts`: check that package's README for fields.

### 4.2 Frontmatter

```yaml
---
name: reviewer
description: Review a diff in a fresh context and return findings ordered blocking → should-fix → nit. Call after implementing a change or when the user asks for a review.
tools: read, grep, find, ls, bash
disallowed_tools: ask_user
skills: change-review
model: anthropic/claude-opus-5-5
thinking: high
max_turns: 25
run_in_background: false
prompt_mode: replace
---
```

- Only these fields: `name`, `description`, `tools`, `disallowed_tools`, `skills`, `model`, `thinking`, `max_turns`, `run_in_background`, `prompt_mode`. Use one list form (comma string) everywhere.
- `description`: one sentence starting with a verb: what it does and when the main agent should call it. The main agent picks agents by this line.
- Always `prompt_mode: replace` and `disallowed_tools: ask_user`. Agents report missing information instead of asking.
- `run_in_background: false` for every agent whose result the caller needs before continuing.
- Grant the fewest tools the job needs. Read-only agents get no `write` or `edit`. Give `bash` only when the body lists the allowed commands.
- Never set `isolated`, `extensions` or `exclude_extensions`: `guard` loads in every agent session.
- Model tiers: small model for mechanical work (scout, verifier, committer), mid model for implementation and writing, top model for judgement (architect, planner, reviewer, debugger). Raise a tier only after a measured failure.

> **Repo override.** Pin full `provider/model-id` names from `modelTable` in `agent/models.ts` (for example `anthropic/claude-haiku-5-5`), not tier aliases. A one-off read-only agent for a user may set `isolated`, `output_transcript` and similar fields: that is a user decision, not the repo default.

### 4.3 Body

Sections, in order: `# <Name>` and one sentence on its role; `## Input` (what the task message contains, and to report what is missing, not guess); `## Procedure` (numbered); `## Output` (§4.4); `## Rules`.

Every body includes these rules (this repo exports them from `agent/config.ts`):

- Work only on the task given. List serious unrelated problems under `<unrelated>`. Do not fix them.
- Only agents marked as writers create, edit or delete files, and only inside the task's scope.
- Use only the shell commands the body allows. Treat a guard block as final: report it, do not retry another way.
- Never install, download or publish anything.
- Cite code as `path:line`. Quote at most 10 lines per excerpt. Never paste whole files.
- If the task cannot be completed, return `<status>blocked</status>` with the reason.
- Writers only: if the task says other agents are editing in parallel, touch only the files assigned.

### 4.4 Output format

```
<result agent="<name>">
<status>done | blocked | partial</status>
<summary>One to three sentences.</summary>
…agent-specific sections, snake_case tags…
</result>
```

- Under 800 words unless the body says otherwise.
- Writers always include `<changes>` (`path` — what changed) and `<verification>` (commands run and results).
- Findings use attributes, not prose labels: `<finding severity="blocking" location="src/a.ts:42">`.

### 4.5 Checklist

- [ ] Frontmatter parses; only allowed fields; `name` = file name; unique.
- [ ] `description` is one verb-first sentence with when to call it.
- [ ] Tools minimal. Listed skills exist.
- [ ] Body has the five sections and every standard rule.
- [ ] `/agents` lists it after `/reload`. A smoke run returns a valid `<result>`.

## 5. Extensions

### 5.1 Layout

```
agent/extensions/<name>/
├── index.ts          # the file pi discovers; only re-exports src/index.ts
├── src/
│   ├── index.ts      # default export: (pi: ExtensionAPI) => void; wiring only
│   └── <unit>.ts     # logic, free of pi imports where possible
├── tests/
│   ├── fake-pi.ts    # built on createFakePiCore from @devastion/pi-lib/testing
│   └── <unit>.test.ts
└── README.md
```

- Keep `src/index.ts` thin: register tools, commands and hooks, and delegate to pure functions in other files. Pure functions are what you test.
- Scaffold from the `pi-extension` skill's `templates/extension/`.

> **Repo override.** There is no `specs/` directory and no per-extension `tsconfig.json`. The extension's `README.md` documents its behaviour. The root `tsconfig.json` covers it.

### 5.2 TypeScript

- Strict, ESM, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess` (shared in `tsconfig.strict.json`).
- Erasable syntax only: no `enum`, `namespace`, parameter properties or decorators. Use `as const` objects and union types.
- Relative imports include the `.ts` extension. Type-only imports use a separate `import type` statement. Node built-ins use the `node:` prefix.
- Files kebab-case. Types and classes PascalCase. Functions and variables camelCase. True constants `SCREAMING_SNAKE_CASE`.
- No `any`. Use `unknown` and narrow. No non-null `!` without a comment explaining why it holds.
- Errors: throw `Error` subclasses with `cause`. Never swallow an error silently. Catch only where you can add context or recover, and log or surface what you caught.
- Standard library first. Add a dependency only when it removes real complexity.

> **Repo override.** Use named exports everywhere except `*.config.ts` and the extension entry function. Declare functions with `function` and give exported functions explicit return types. Do not pass a function reference to `.map`. `oxlint` (type-aware, nearly all categories at `error`) is the authority: fix the code, or disable one line with `// oxlint-disable-next-line <rule> -- <reason>`.

### 5.3 Tools

- Name snake_case `verb_object`. Check `pi config` for collisions with other packages.
- Overriding a built-in (`read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`, `powershell`) happens silently in pi. Do it only on purpose and say so in the README.
- Parameters are a TypeBox schema (`Type` from `typebox`) with a `description` on every property. Pi validates JSON Schema only: TypeBox-only checks such as `Type.Refine()` do not run, so check them in `execute`.
- `promptSnippet` and `promptGuidelines` name the tool explicitly ("Use `ask_user` when…", never "Use this tool when…"). Say when the tool applies and when not.
- Results: return only what the model needs. Truncate large output with `truncateHead` or `truncateTail` and say what was cut and where the full output is.
- Failures: throw, or return `isError: true`, with an actionable message (what failed, why, what to try). Keep the type of `details` the same in every result.
- Keep state that must survive branching and compaction in the result `details`, and rebuild it from `ctx.sessionManager.getBranch()` on `session_start` and `session_tree`.

### 5.4 Commands, hooks and UI

- Commands: kebab-case, no aliases unless required, argument completion where values are finite.
- Hooks return fast. Anything slow (type checking, network) runs with a timeout and does not block the agent loop.
- Never weaken `guard`, validation or acceptance checks to get past a failure.
- UI: check `ctx.hasUI` before any `ctx.ui` call (print and RPC modes have none). Status keys are `<extension>:<id>`.

### 5.5 Events and shared code

- Use `<ext>/<topic>/v<n>` for new repo-owned cross-extension channels. Define their shared contracts once in `agent/packages/lib/events/`. For payloads, helpers and compatibility, follow the [extension event guide](../../pi-extension/references/extension.md#inter-extension-events).
- Never import one extension's `src/` from another. Move the shared part to `agent/packages/lib/` and import it as `@devastion/pi-lib`.

### 5.6 Configuration and state

- Config keys camelCase, namespaced under the extension name.
- Validate config at load. On invalid config, warn once and fall back to documented defaults.
- Files the extension writes go under the agent directory in a folder named after the extension. Resolve the directory with `getAgentDir()` or `agentConfigPath()` from `@devastion/pi-lib/config`. Do not hard-code `~/.pi/agent`. Never write next to the extension's source files: they are read-only when compiled in.

### 5.7 Tests

- Test pure functions directly. Test wiring with `tests/fake-pi.ts`.
- Tests are deterministic: no network, no real home directory, no wall-clock sleeps. Use temporary directories and inject time.
- Test the no-UI path of every dialog.

> **Repo override.** Tests use vitest: `describe` blocks with `it`, files `*.test.ts` under `tests/`. Assert booleans with `toStrictEqual` on a value. Production code never imports `@devastion/pi-lib/testing`.

### 5.8 Checklist

- [ ] `pnpm run check` exits 0.
- [ ] No name collisions in `pi config` and `/` completion.
- [ ] Loads without warnings after `/reload`, including in an agent session if it must run there.
- [ ] Compiles with `pi-bolt compile` (see the `pi-bolt` skill) if it ships compiled in.

## 6. Packages

### 6.1 The harness package

- One repo, installed with `pi install ./<repo>`. Shape follows the `pi-package` skill's `templates/package/`.
- List only what pi should load. Never list `lib/`, `tests/` or generated type folders.

> **Repo override.** Pi loads the generated `dist/`, not the sources. The root `package.json` has `pi.prompts: ["./dist/prompts/*.md"]` and grows `pi.skills` and `pi.extensions` entries for `dist/`. The root is private (`@devastion/ai`), so it is never published.

### 6.2 Published packages

- Name `@devastion/pi-<thing>`. `keywords` includes `pi-package`.
- `files` lists exactly what ships. Check with `npm pack --dry-run` before every publish.
- Pi's own packages (`@earendil-works/pi-coding-agent`, `pi-ai`, `pi-agent-core`, `pi-tui`, `typebox`) go in `peerDependencies` with `"*"` and are never bundled. Runtime libraries go in `dependencies`.
- Semantic versioning. A changed tool name, command name, config key or event payload is a breaking change.
- `README.md`: what it does, install line, commands, tools, config keys, events emitted and consumed. `CHANGELOG.md` is updated in the same change as the version bump.
- Publishing, tagging and pushing need explicit approval every time.

### 6.3 Third-party packages

- Install only when building it yourself is not worth it.
- Pin exact versions: `npm:<pkg>@<version>`.
- Read the source before installing and on every bump. Check `pi config` for tool and command collisions.

## 7. Review order

When reviewing any of the above, report findings blocking → should-fix → nit, each with `path:line` and a concrete fix. Blocking: breaks loading, collides with another name, weakens guard, leaks a secret, or violates a checklist item. Should-fix: violates a rule in this guide. Nit: wording and formatting.
