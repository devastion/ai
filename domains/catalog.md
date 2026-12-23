# Domain catalog

What each domain contains: skills, prompt commands and agents.
Resource rules and file formats are in the [README](../README.md#domains). The tools and
commands that once shipped here as pi extensions (structural search, `/changes`,
`/commit`, web search) now live in the `agent` CLI.

Prompts appear as `/name` commands. Templates with `subagents` frontmatter delegate directly. Other templates run in the parent session, which can delegate read-only work and review the results before acting.

## Requirements

| Domain                  | Requires        |
| ----------------------- | --------------- |
| [career](#career)       | design, writing |
| [code](#code)           | none            |
| [debugging](#debugging) | code, testing   |
| [design](#design)       | none            |
| [git](#git)             | none            |
| [growth](#growth)       | none            |
| [harness](#harness)     | testing         |
| [product](#product)     | none            |
| [research](#research)   | code            |
| [sessions](#sessions)   | none            |
| [testing](#testing)     | code, git       |
| [writing](#writing)     | none            |

Each machine chooses its domains in `nix-systems`; a domain's `requires` come with it. `pnpm ai check` fails when a domain requires an unknown domain or the requirements form a cycle.

## career

Disabled by default. Requires `design` and `writing`.

**Skills:** `case-study-writing`, `linkedin-analysis` (compares published
posts from exports or metrics; ships `scripts/metrics.py`), `linkedin-writing`
(interviews the author, drafts and reviews posts and comments),
`brag-document` (gathers recent commits and session notes, then drafts
confirmed entries), `personal-positioning`, `portfolio-review`, `profile-optimization`,
`resume-tailoring`.

**Prompts:** `/case-study <notes or bullet> [target role]`,
`/comment <post or thread>`, `/interview [topic]`,
`/personal-brand [goal or notes]`, `/portfolio-review <url or path>`,
`/post <topic, notes or story>`, `/post-review <draft>`,
`/post-stats <export or metrics>`, `/profile-rewrite <profile> [target role]`,
`/repurpose <source>`, `/tailor <job description> [resume]`.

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

**Agents:** none.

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

| Agent | Thinking | Purpose |
| ------------------- | --------------------------------------------------------- |
| `architect` | high | Module boundaries, state ownership and the smallest plan |
| `comment-sicko` | medium | Find comments to delete in a scoped diff |
| `critic` | high | Challenge a decision against its requirements |
| `explorer` | low | Map a bounded area: entry points, paths, consumers, tests |
| `reviewer` | high | Review a scoped diff for reachable regressions |
| `security-reviewer` | high | Assess a trust boundary and least-privilege fixes |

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

## growth

Disabled by default. No requirements.

**Skills:** `ab-testing`, `analytics`, `content-research`, `technical-seo`.

**Prompts:** `/seo <public URL or local route>`.

**Agents:** none.

## product

**Skills:** `competitors`, `pricing`, `product-direction` (ships
`references/brand.md`, `vision.md` and `voice.md`), `product-naming`,
`product-positioning`, `product-review` (checks a feature against approved
direction).

**Prompts:** `/product-init`, `/vision-md`, `/brand-md`, `/voice-md`
(each takes `[product and context]`), `/product-brief <feature or decision>`,
`/product-review <proposal or implementation>`,
`/product-docs [directory]` (lists which direction documents exist),
`/naming <product, audience and constraints>`.

**Agents:** none.

## testing

Requires `code` and `git`.

**Skills:** `defect-reporting`, `exploratory-testing`, `flaky-test-analysis`,
`qa-session`, `risk-based-testing`, `test-coverage-analysis`, `test-design`,
`test-matrix` (ships `scripts/pairwise.mjs`, plain Node).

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

## research

**Skills:** `evidence-verification`, `technical-research`, `verify-figures`.

**Prompts:** `/factcheck <claims or document>`,
`/research <question and optional version or platform>`.

**Agents:** `source-researcher` (medium): answers a bounded public question from
primary sources, with citations. Tools: `read`, `web_search`, `web_fetch`,
`docs_fetch`, `github`.

## harness

**Skills:** `skill-authoring` (writing and testing skills; ships
`scripts/balance.py`).

**Prompts:** `/correct` turns a recurring agent mistake into a check; `/distill` proposes a reusable instruction; `/sharpen` narrows a task; `/probe` plans skill evaluations or interprets existing reports.

**Agents:** `eval-analyst` interprets saved skill evaluation reports.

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

## writing

**Skills:** `content-review`, `personal-voice` (ships `assets/voice.md`),
`prose-compare` (protected Markdown content between two versions; ships
`scripts/compare.py`), `technical-writing`, `unslop`.

**Prompts:** `/firstread <draft and reader>` (where a first-time reader loses
the thread), `/proofread <draft>` (lists errors without editing),
`/rewrite <file or text and audience>` (rewrites prose, keeps facts and examples).

**Agents:** none.
