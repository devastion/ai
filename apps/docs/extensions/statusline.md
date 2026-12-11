# @devastion/statusline

The **Statusline**: replaces Pi's footer under the prompt in interactive sessions. Compiled into the agents that list
`statusline` in `apps/agents/agent.config.ts` (Pi 1.9.1). Print, JSON and RPC runs keep no footer.

- Entry: `src/index.ts` installs the footer and refreshes it on Pi's events.
- Logic: `src/render.ts` (rows and how they shrink), `src/git.ts` (repo root and dirty counts), `src/usage.ts` (token
  and cost totals), `src/glyphs.ts` (the Unicode and ASCII symbol sets).
- Options: `src/config.ts`, key `statusline`. To get Pi's footer back, remove `statusline` from the agent's
  extensions.

## Rows

| Row      | Left                                                                                                                        | Right                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Location | Directory, session name, `⎇ branch` with `⚠ operation` and `+staged ~modified ?untracked`                                   | Model `·` thinking level                                     |
| Usage    | `ctx` bar and context percentage: muted, amber `⚠` from 10 points below the compaction point, red `✗` at it; `?` if unknown | `⏱` run time, `↑input ↓output` tokens, `prompt/session` cost |
| Statuses | Every **Extension status** (such as `⏸ plan`), sorted by key, joined with `·`                                               |                                                              |

- The directory is the repo's folder name and the path inside it (`ai/packages/vim`); outside a git repo, the full
  path.
- During a rebase, merge, cherry-pick, revert or bisect, the branch turns amber and shows the operation
  (`⎇ main ⚠ rebase`).
- The compaction point is the percentage of the context window where Pi compacts: the window minus
  `compaction.reserveTokens` (the model's override in `compaction.modelOverrides`, then the setting, then Pi's
  default). With compaction off or an unknown window, amber starts at 75% and red at 90%.
- Prompt cost is what the active branch spent since your last message; session cost is the whole branch.
- With `ascii` on, every symbol is plain ASCII (`git:`, `t`, `^`, `v`, `#`, `.`, `!`, `x`, `|`, `~`).
- The thinking level shows only for reasoning models, and not when it is `off`.
- Tokens and cost count the active branch of the session tree only: branches left behind by `/tree` do not add up.
- The status row is absent when no extension has posted a status.
- The run time counts from `agent_start` and ticks every second while the run is going. When the run settles (or is
  aborted) it stops and stays, dimmed, until the next run starts. It is absent before the first run of a session.
  The clock format (`mm:ss`, `h:mm:ss` from an hour) is adapted from
  [`@spences10/pi-turn-timer`](https://github.com/spences10/my-pi/tree/main/packages/pi-turn-timer) 0.1.1 (MIT,
  Scott Spence); its working message and "Completed in" session entries are left out.

On a narrow terminal each row drops detail until it fits: the location row first drops the thinking level, then
shortens the directory to its last folder and drops the session name, then drops the dirty counts (the operation
stays), then drops the directory; the usage row drops the tokens, then the prompt cost (leaving the session cost), then
the run time, then shortens the bar, then drops it. A row that still does not fit is cut off with `…`.

## Refreshing

The git branch comes from Pi, which watches `HEAD`. Dirty counts come from `git status` and the operation from the git directory, run at most once every two
seconds and never two at a time, after each tool result, after a run settles and when the branch changes. Outside a
git repo the location row shows no branch or counts.

<!--@include: ../.vitepress/options/statusline.md-->
