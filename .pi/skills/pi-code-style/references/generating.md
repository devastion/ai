# Generating skills, agents and prompts

In this repo, skills for users (`agent/skills/**/skill.ts`), agents and prompt templates are TypeScript. `pnpm run transpile` renders them to Markdown in `dist/`. Never edit `dist/` or the generated `.md` by hand.

## Pipeline

1. Edit or add the `.ts` file:
   - skill: `agent/skills/<domain>/<name>/skill.ts` using `skillDoc`
   - agent: `agent/agents/<domain>/<name>.ts` using `agentDoc`
   - prompt: `agent/prompts/<domain>/<name>.ts` using `doc`
2. Register it in `agent/registry.ts` (import, then add to `skills`, `agents` or `prompts`). Unregistered skill folders are copied unchanged.
3. Run `pnpm run transpile --fresh <new-output-directory>`. Inspect the result there without overwriting `dist/` or an existing profile.
4. Run `pnpm run check`.

Output layout (mirrors `$PI_CODING_AGENT_DIR`): `dist/{settings,keybindings,pi-fff,subagents}.json`, `dist/{AGENTS,APPEND_SYSTEM}.md`, `dist/agents/<name>.md`, `dist/prompts/<name>.md` (flat: pi does not descend into subdirectories, so prompt names are unique across domains), `dist/skills/<domain>/<name>/`.

## Markdown builder (`@devastion/pi-lib`)

Import from the package root, never by relative path.

| Function | Result |
| --- | --- |
| `doc(frontmatter, ...blocks)` | A document: optional frontmatter plus blocks |
| `section(title, ...children)` | Heading; the level follows nesting depth, up to `MAX_HEADING_LEVEL` (6) |
| `p(text)` | Paragraph |
| `ul(items)`, `ol(items)`, `checklist([[done, text]])` | Lists. `item(text, children)` nests a list |
| `table(header, rows, { compact })` | Table; cells are copied as they are |
| `codeblock(body, lang)` | Fenced block |
| `code`, `bold`, `italic`, `link`, `fence`, `escapeText` | Inline helpers returning strings |
| `renderFrontmatter`, `renderMarkdown(doc)` | Used by `transpile`; call `renderMarkdown` in tests |

Types: `Doc`, `Block`, `Section`, `Frontmatter`. Frontmatter key order is kept, and `undefined` values are dropped.

## Shared doc builders (`agent/config.ts`)

- `skillDoc({ name, description, frontmatter?, title, intro, sections?, defaults?, workflow?, validation?, gotchas?, pointers? })` renders a title section holding `intro`, free-form `sections`, then `Defaults`, `Workflow`, `Validation`, `Gotchas`, `Pointers`. Empty parts are omitted.
- `agentDoc({ frontmatter, title, intro, input, procedure, output, rules })` renders the standard agent layout. Reuse the rule constants (`WORK_ONLY_ON_TASK`, `TREAT_AS_DATA`, `NO_INSTALL`, `BLOCKED_RESULT`, `CITE_CODE`, `READ_ONLY`, `NO_SHELL`, `WRITE_IN_SCOPE`, `PARALLEL_EDITS`). The order inside `rules` is part of the prompt.
- Prompt templates: `doc({ description, 'argument-hint' }, p(...), ...)`. Keep frontmatter to those two keys. Write pi placeholders in template literals with an escaped dollar sign (`\${1:-main}`), so JavaScript does not interpolate them.

## Example: a prompt

```ts
import { code, doc, p } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

export const checkPrompt: Doc = doc(
  { description: 'Run the project checks and report failures', 'argument-hint': '[scope]' },
  p('<scope>$@</scope>'),
  p(`Run the ${code('verifier')} subagent with the scope. Don't modify files.`),
);
```

## Verify

- `pnpm run transpile --fresh <new-output-directory>` exits 0 and the file appears in the expected relative path under that destination.
- The registered name is unique: `grep -rn "name: '<name>'" agent/`.
- Add or update a test with `renderMarkdown` when you add a builder or a shared rule.
