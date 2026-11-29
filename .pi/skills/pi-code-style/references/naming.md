# Naming

Every name is an identifier somewhere. Pick it once and keep it. Renaming a tool, command, event or entry type breaks old sessions and other extensions.

Pi enforces names only for skills. Pi also reserves `:` (`/skill:<name>`, duplicate commands become `/name:1`), so keep `:` out of every name you choose.

## pi resources

| Kind | Name source | Shape | Example |
| --- | --- | --- | --- |
| Skill | frontmatter `name` = directory name | kebab-case noun phrase, globally unique, ≤64 chars, no leading/trailing/double hyphens | `change-review`, `python-uv` |
| Skill domain | directory under `agent/skills/` | single lowercase noun; grouping only, not a namespace | `code`, `review`, `git` |
| Prompt template | filename (without `.md`) | short kebab-case verb you type as `/name` | `review`, `tdd`, `check` |
| Extension | directory name (`<name>/index.ts`) | kebab-case feature noun | `guard`, `loop-guard` |
| Extension command | `pi.registerCommand(name)` | kebab-case verb, must not clash with prompt template names | `/code` |
| Extension tool | `pi.registerTool({ name })` | snake_case `verb_object`, never a built-in name (`read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`, `powershell`) unless overriding on purpose | `ask_user` |
| Extension event | `pi.events` name | `<ext>/<topic>/v<n>`; a request to re-publish state is `<ext>/<topic>/request/v<n>` | `ssh/status/v1`, `ssh/status/request/v1`, `metrics/event/v1` |
| Extension flag | `pi.registerFlag(name)` | kebab-case, prefixed with the extension name | `guard-strict` |
| Status, widget, message, entry id | `<extension>:<id>` (one shared namespace) | extension name, colon, id | `guard:status`, `todo:list` |
| Agent (pi-subagents) | filename = frontmatter `name` | kebab-case role noun, globally unique across domains, no `:` | `security-reviewer` |
| Agent output section | XML tag in the agent's result | snake_case noun | `<root_cause>`, `<ruled_out>` |
| Theme | filename (without `.json`) | kebab-case | `devastion-dark` |
| Package | `package.json` `name` | `@devastion/pi-<thing>`, with the `pi-package` keyword | `@devastion/pi-header` |

> **Repo override.** The workspace root is `@devastion/ai` (private, not a pi package). The shared library is `@devastion/pi-lib`. `@devastion/agent` (`agent/package.json`) is the planned published single binary, an exception to the `pi-<thing>` rule. Pi shares one namespace for status, widget, message and entry ids, hence the `<extension>:<id>` shape.

## Frontmatter and config keys (follow the consumer)

| Kind | Case | Example |
| --- | --- | --- |
| Skill frontmatter (Agent Skills spec) | kebab-case | `disable-model-invocation` |
| Prompt template frontmatter | kebab-case | `argument-hint` |
| pi-subagents agent frontmatter | snake_case | `disallowed_tools`, `run_in_background` |
| pi `settings.json` keys | camelCase | `enableSkillCommands` |
| Extension config keys (own JSON) | camelCase, namespaced under the extension name | `{ "guard": { "allowPaths": [] } }` |
| Metrics record fields | camelCase | `durationMs`, `outputBytes` |

## Code

| Kind | Name source | Shape | Example |
| --- | --- | --- | --- |
| TS source file | filename | kebab-case, `.ts` extension in imports | `parse-command.ts` |
| TS entry | filename | root `index.ts` re-exports `src/index.ts` | `guard/index.ts` |
| TS test file | filename | `<unit>.test.ts` next to or under `tests/` | `parse-command.test.ts` |
| TS types / classes | identifier | PascalCase | `GuardRule` |
| TS functions / variables | identifier | camelCase | `matchRule` |
| TS constants | identifier | SCREAMING_SNAKE_CASE for true constants only | `MAX_OUTPUT_BYTES` |
| Shared library | directory under the lib package | kebab-case noun, not an extension | `lib/clipboard` |
| Python module / package | filename | snake_case | `pi_provider.py` |
| Python test file | filename | `test_<unit>.py` | `test_pi_provider.py` |
| Shell script | filename | kebab-case, `.sh` | `check-tokens.sh` |

> **Repo override.** The shared library lives in `agent/packages/lib/<name>/` and is imported by package name (`@devastion/pi-lib`, `@devastion/pi-lib/config`), never by relative path.

## Skill internals

| Kind | Location | Shape | Example |
| --- | --- | --- | --- |
| Reference doc | `references/` | kebab-case topic noun | `references/zsh-config.md` |
| Template | `templates/` | real target filename, or kebab-case | `templates/runbook.md`, `templates/package.json` |
| Script | `scripts/` | kebab-case `verb-object` | `scripts/validate-skill.ts` |
| Template token | inside templates | `__SCREAMING_SNAKE__` | `__EXT_NAME__` |

## Nix (pi-bolt)

| Kind | Name source | Shape | Example |
| --- | --- | --- | --- |
| Flake package | `packages.<system>.<name>` | kebab-case | `pi-bolt` |
| Home-manager module | `homeManagerModules.<name>` | kebab-case | `pi-bolt` |
| Home-manager options | `programs.<name>.<option>` | camelCase options under the kebab-case program | `programs.pi-bolt.extraSkills` |
| Nix files | filename | kebab-case, `default.nix` per directory | `nix/home-manager.nix` |
| Store share dir | package output | `$out/share/<package>/<kind>` | `$out/share/pi-bolt/skills` |

## Environment and filesystem

| Kind | Shape | Example |
| --- | --- | --- |
| Env var | SCREAMING_SNAKE_CASE, `PI_BOLT_` prefix for your own | `PI_BOLT_METRICS_DIR` |
| Extension state dir | `~/.pi/agent/<ext>/` (resolve with `getAgentDir()`, never hard-code) | `~/.pi/agent/metrics/` |
| Dated data file | `YYYY-MM-DD.<ext>` | `2026-11-29.jsonl` |

## Docs and repo

| Kind | Name source | Shape | Example |
| --- | --- | --- | --- |
| Spec | `specs/<name>.md` | same name as the extension or lib it specifies; `lib-` prefix for libs | `specs/guard.md`, `specs/lib-clipboard.md` |
| Generator prompt | `prompts/create-<kind>.md` | `create-` + plural kind | `prompts/create-skills.md` |
| Agent-facing root docs | fixed names | UPPERCASE | `AGENTS.md`, `README.md` |
| Placeholder in specs | marker | `**VERIFY**` | `**VERIFY** the tool name` |
| Git branch | branch name | `<type>/<kebab-summary>` | `feat/loop-guard`, `fix/ssh-osc52` |
| Commit subject | Conventional Commits | `<type>(<scope>): <imperative>`; scope = extension, skill or `nix` | `feat(guard): block force-push to main` |
| Release tag | git tag | `v<semver>` | `v0.3.0` |

> **Repo override.** `specs/` and `prompts/create-*.md` do not exist here. Extension docs are `agent/extensions/<name>/README.md`. Commit subjects follow the global rule (plain imperative, 50/72) unless the repo history uses Conventional Commits.
