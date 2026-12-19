# Domain catalog

What each domain contains: skills, prompt commands, agents, and extensions.
Resource rules and file formats are in [Domains](./packages.md).

Prompts appear as `/name` commands. Templates with `subagents` frontmatter delegate directly. Other templates run in the parent session, which can delegate read-only work and review the results before acting.

## Status

| Domain                  | Enabled | Requires        |
| ----------------------- | ------- | --------------- |
| [career](#career)       | no      | design, writing |
| [code](#code)           | yes     | none            |
| [debugging](#debugging) | yes     | code, testing   |
| [design](#design)       | yes     | none            |
| [git](#git)             | yes     | none            |
| [growth](#growth)       | no      | none            |
| [harness](#harness)     | yes     | testing         |
| [product](#product)     | yes     | none            |
| [research](#research)   | yes     | code            |
| [sessions](#sessions)   | yes     | none            |
| [testing](#testing)     | yes     | code, git       |
| [writing](#writing)     | yes     | none            |

Enabling a domain that requires a disabled one fails discovery. Enable the required domains first.

## career

Disabled by default. Requires `design` and `writing`.

**Skills:** `case-study-writing`, `linkedin-analysis` (compares published
posts from exports or metrics; ships `scripts/metrics.py`), `linkedin-writing`
(interviews the author, drafts and reviews posts and comments),
`personal-positioning`, `portfolio-review`, `profile-optimization`,
`resume-tailoring`.

**Prompts:** `/case-study <notes or bullet> [target role]`,
`/comment <post or thread>`, `/interview [topic]`,
`/personal-brand [goal or notes]`, `/portfolio-review <url or path>`,
`/post <topic, notes or story>`, `/post-review <draft>`,
`/post-stats <export or metrics>`, `/profile-rewrite <profile> [target role]`,
`/repurpose <source>`, `/tailor <job description> [resume]`.

**Extensions:**

- `brag.ts`: `/brag [days]` collects recent commits from your Git identity and
  prior Pi sessions in the current directory, as raw evidence. Accepts 1–730
  days; the default is 90. Needs UI. Skips commits when no Git email is set.

## design

**Skills:** `accessibility-review`, `design-system`, `ui-review`, `ux-review`.

- `accessibility-review`: keyboard access, focus, accessible names, semantics,
  announcements and form errors in web interfaces.
- `design-system`: extracts or updates a product's `DESIGN.md` from evidence.
- `ui-review`: visual hierarchy, consistency, responsive layout and interaction
  states of an existing interface.
- `ux-review`: task flows, onboarding, trust and whether people can complete a goal.

**Prompts:** `/a11y <component, flow or page>`, `/design-md [product, repository, URL or screenshots]`,
`/ui <screen, route or component>`, `/ux <user goal, flow or product surface>`.

**Agents, extensions, lib:** none.

## code

**Skills:** `acceptance-criteria`, `api-design`, `change-impact`,
`concurrency-analysis`, `dependency-analysis`, `evidence`, `handoff`,
`issue-workflow`, `migration-planning`, `red-green`, `research-first`,
`safe-refactoring`, `security-review`, `typescript-best-practices`.

**Prompts:**

| Prompt                                           | Purpose                                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `/audit <subsystem and concern>`                 | Audit a bounded subsystem for correctness, security and operational risk. The parent coordinates specialist reviews. |
| `/blast-radius [diff, branch or change]`         | Map downstream impact in the parent session.                                                                         |
| `/challenge <proposal and constraints>`          | Fresh critique of a proposal and simpler alternatives. Delegates to `critic`.                                        |
| `/cleanup [directory, package or feature]`       | Find removable code, with evidence for each deletion.                                                                |
| `/compare <options, goal and constraints>`       | Compare alternatives against project constraints.                                                                    |
| `/contracts <module, interface or path>`         | Separate guarantees from accidental behavior.                                                                        |
| `/impact <proposed change or diff scope>`        | Map affected consumers and compatibility risks. Delegates to `explorer`.                                             |
| `/implement <plan or task id>`                   | Implement an approved plan step by step, running each check before reporting it.                                     |
| `/new-issue <request>`                           | Draft an issue record to paste into `/issue`; does not start the workflow.                                           |
| `/no-comments [files or diff]`                   | The parent reviews comment findings and handles approved edits.                                                      |
| `/plan <issue text or task id>`                  | Draft a numbered execution plan for an issue; does not start implementation.                                         |
| `/review [staged, working tree, range or patch]` | The parent scopes the patch and coordinates review.                                                                  |
| `/simplify <file, symbol or scope>`              | Remove unnecessary complexity while preserving behavior.                                                             |
| `/trace [behavior or starting point]`            | Follow an input or state change to its result. Delegates to `explorer`.                                              |
| `/understand [area or question]`                 | Explain how a subsystem fits together, without changing it. Delegates to `explorer`.                                 |
| `/upgrade <package and version>`                 | Assess an upgrade against the resolved version and real consumers.                                                   |

**Agents (6):**

| Agent               | Thinking | Purpose                                                   |
| ------------------- | -------- | --------------------------------------------------------- |
| `architect`         | high     | Module boundaries, state ownership and the smallest plan  |
| `comment-sicko`     | medium   | Find comments to delete in a scoped diff                  |
| `critic`            | high     | Challenge a decision against its requirements             |
| `explorer`          | low      | Map a bounded area: entry points, paths, consumers, tests |
| `reviewer`          | high     | Review a scoped diff for reachable regressions            |
| `security-reviewer` | high     | Assess a trust boundary and least-privilege fixes         |

**Extensions:**

- `lsp.ts`: registers `lsp_definition`, `lsp_references`, `lsp_hover` and
  `lsp_symbols`. After a successful `edit` or `write`, appends TypeScript
  diagnostics to the result. Runs only on macOS and Linux, and only in trusted
  local, non-SSH workspaces.
- `structure.ts`: registers `structural_search` (AST search with `ast-grep`) and
  `workspace_overview` (file counts and top-level entries). It runs the
  `ast-grep` binary, not `sg`.

## debugging

Failure diagnosis and reproduction, performance investigations and regression isolation.

**Skills:** `performance-investigation`, `regression-isolation`, `root-cause-analysis`.

**Prompts:** `/benchmark`, `/bisect`, `/diagnose`, `/repro`.

**Agents:** `investigator`.

## git

**Skills:** `git-archaeology`.

**Prompts:**

| Prompt                                          | Purpose                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `/history <symbol, path, behavior or revision>` | Recover the reason behind a decision from history. Delegates to `historian`. |
| `/pr [base, range or patch]`                    | Draft a pull request from the real comparison. Does not publish.             |
| `/scope <intent and optional diff>`             | Find changes outside the stated intent and propose a split.                  |

**Agents:** `historian` (medium): reconstructs a decision from Git history.

**Extensions:**

- `changes.ts`: `/changes` browses staged, unstaged and untracked paths. Needs
  the interactive TUI and a trusted local worktree.
- `commit.ts`: `/commit` proposes a message for staged changes and commits them
  when asked. The TUI review shows the full proposal in pages and requires the
  final page to be shown before approval. Needs a trusted project.

**lib:** `git-changes.ts` handles diffs and changed lines. `commit-plan.ts` validates proposals. Local Git execution, history, clean-target checks and workspace fingerprints live in `packages/shared/git-workspace.ts`.

## growth

Disabled by default. No requirements.

**Skills:** `ab-testing`, `analytics`, `content-research`, `technical-seo`.

**Prompts:** `/seo <public URL or local route>`.

**Agents, extensions, lib:** none.

## product

**Skills:** `competitors`, `pricing`, `product-direction` (ships
`references/brand.md`, `vision.md` and `voice.md`), `product-naming`,
`product-positioning`, `product-review` (checks a feature against approved
direction).

**Prompts:** `/product-init`, `/vision-md`, `/brand-md`, `/voice-md`
(each takes `[product and context]`), `/product-brief <feature or decision>`,
`/product-review <proposal or implementation>`,
`/naming <product, audience and constraints>`.

**Extensions:**

- `product-docs.ts`: `/product-docs` reports the state of eight project-root
  documents: `VISION.md`, `BRAND.md`, `VOICE.md`, `DESIGN.md`, `STRATEGY.md`,
  `AUDIENCE.md`, `PRINCIPLES.md` and `ROADMAP.md`. Each is shown as Present,
  Empty, Missing or Unreadable. For missing VISION, BRAND or VOICE it suggests
  the matching prompt. Needs UI, a trusted project and a non-SSH session.

**Agents, lib:** none.

## testing

Requires `code` and `git`.

**Skills:** `defect-reporting`, `exploratory-testing`, `flaky-test-analysis`,
`risk-based-testing`, `test-coverage-analysis`, `test-design`.

**Prompts:**

| Prompt                                           | Purpose                                               |
| ------------------------------------------------ | ----------------------------------------------------- |
| `/bug [symptom or observations]`                 | Draft a reproducible bug report. Does not file it.    |
| `/coverage [contract, module or report]`         | Check whether assertions would catch broken behavior. |
| `/explore-qa <flow, environment and time limit>` | Explore a flow within a charter.                      |
| `/verify <target and criteria>`                  | Delegate an independent check against requirements.   |
| `/flake [test, run IDs or logs]`                 | Compare passing and failing attempts.                 |
| `/qa [feature, diff or release]`                 | Prioritize checks by user risk.                       |
| `/regression [diff, range or feature]`           | Select regression checks.                             |
| `/release-check [candidate and criteria]`        | Recommend ship or hold from the evidence.             |
| `/smoke [build, feature and time budget]`        | Check the core user journey.                          |

**Agents:** `test-designer`, `verifier`.

**Extensions:**

- `checks.ts`: `/checks` reports whether recent local Bash validations are still current.

- `coverage-report.ts`: `/coverage-report` reads LCOV and lists uncovered
  changed lines against HEAD.
- `qa-evidence.ts`: `/qa-evidence` collects notes, screenshot paths, checklist
  items and check results.
- `qa-session.ts`: `/qa-session` tracks a manual checklist and exports Markdown.
- `test-matrix.ts`: `/test-matrix` generates pairwise scenarios from
  `name=value,value` factors.
- `test-report.ts`: `/test-report` reads JUnit XML, groups failures and
  compares with a baseline.

**lib:** `command.ts` (shared command plumbing, Markdown export that refuses
reserved names such as `AGENTS.md`), `junit.ts` (streaming JUnit parser).

## research

**Skills:** `evidence-verification`, `technical-research`.

**Prompts:** `/factcheck <claims or document>`,
`/research <question and optional version or platform>`.

**Agents:** `source-researcher` (medium): answers a bounded public question from
primary sources, with citations. Tools: `read`, `web_search`, `web_fetch`,
`docs_fetch`, `github`.

**Extensions:**

- `web.ts`: registers the tools used above.
  - `web_search`: Exa search, 5 results by default, 10 at most.
  - `web_fetch`: readable text from 1–4 public URLs, 16,000 characters in total.
  - `docs_fetch`: Context7 documentation search. Registered only when
    `CONTEXT7_API_KEY` is set.
  - `github`: reads repositories, issues, PRs and PR diffs through the `gh` CLI.
  - Exa requests use `EXA_API_KEY` when it is set.
- `evidence.ts`: `/evidence` finds figures in the latest reply, tool output or a
  file, or computes a ratio. Needs the TUI.

## harness

**Skills:** `skill-authoring` (writing and testing skills; ships
`scripts/balance.py`).

**Prompts:** `/correct` turns a recurring agent mistake into a check; `/distill` proposes a reusable instruction; `/sharpen` narrows a task; `/probe` plans skill evaluations or interprets existing reports.

**Agents:** `eval-analyst` interprets saved skill evaluation reports.

**Extensions:** `evals.ts`: `/evals` browses reports and evaluates resource behavior.

## sessions

**Skills:** `show-me-your-work` (append-only decision log for unattended work;
ships `scripts/log.sh`).

**Prompts:**

| Prompt                          | Purpose                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| `/bro`                          | Restate the last reply in plain words.                                |
| `/catchup [focus]`              | Summarize changes since your last message and list pending decisions. |
| `/handoff [focus or recipient]` | Write a continuation brief for a fresh session.                       |
| `/in-your-own-words [topic]`    | Restate the goal to confirm understanding.                            |
| `/retro [task]`                 | Review the session for avoidable work and reusable lessons.           |

**Extensions:** `recall.ts`: `/recall <text>` or `/recall --recent` searches
earlier sessions in the current directory.

## writing

**Skills:** `content-review`, `personal-voice` (ships `assets/voice.md`),
`technical-writing`, `unslop`.

**Prompts:** `/firstread <draft and reader>` (where a first-time reader loses
the thread), `/proofread <draft>` (lists errors without editing),
`/rewrite <file or text and audience>` (rewrites prose, keeps facts and examples).

**Extensions:**

- `prose.ts`: `/prose check` validates Markdown structure. `/prose compare`
  checks that protected content is preserved between two files.

**Agents, lib:** none.
