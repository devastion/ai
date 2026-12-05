# statusline

Replaces pi's footer with two lines: session state (path, git, skills, session name, model,
thinking level) and resource use (context bar, cache hit rate, cost, rate limit, stopwatch,
other extensions' statuses). TUI only: in other modes it registers nothing visual and runs no git.

```
~/src/app on ⎇ main [+2 !3 ⇡1] +120 -14 ◆ harnessing-pi ✎ auth-refactor   ◈ claude-opus-5-5 ✦ high
██░░░░░│ 42k/200k cache 81%                         ◎ $0.42 ◔ 5h 37% 1h 20m ⏱ 3m 05s ⎌ 3 ⬡ 2
```

## Configuration

`<agent dir>/statusline.json` (`~/.config/pi/agent/statusline.json` by default; the directory is
`getAgentDir()`, as for `guard`). A bad value falls back to its default with one warning.

| Key                | Default          | Meaning                                              |
| ------------------ | ---------------- | ---------------------------------------------------- |
| `hideStatuses`     | `["subagents"]`  | Extension status ids to leave out                    |
| `pathMaxChars`     | `40`             | Path length before it is cut with a leading `…`      |
| `maxSkills`        | `3`              | Skill names shown before `+N`                        |
| `gitRefreshMs`     | `5000`           | Throttle window of the git refresh                   |
| `stopwatchWarnSec` | `300`            | Stopwatch turns `warning` after this many seconds    |

`/statusline reload` reloads the file and forces a git refresh. Colour thresholds are constants in
`src/thresholds.ts`.

## How it stays fast

`render(width)` reads cached state only. Events write the state; git runs through `pi.exec`
(three commands in parallel, 2 s timeout) on `session_start`, `agent_settled`, `.git/HEAD`
changes (immediately) and after `bash`, `powershell`, `write` and `edit` results (throttled to one
run per `gitRefreshMs`). A failed or timed-out refresh keeps the previous values.

## VERIFY items (1.7.0)

Resolved, with the code that records them:

- Theme tokens `accent success error warning muted dim` exist: `src/colors.ts`.
- `read` path field is `path`: `src/usage.ts`, `guard/src/tools.ts`.
- `ctx.getContextUsage()` returns `{ tokens: number | null, contextWindow, percent } | undefined`:
  `src/usage.ts`.
- Usage fields `input`, `cacheRead`, `cacheWrite`, `cost.total`: `src/usage.ts`.
- Model display name is `name` (fall back to `id`): `src/controller.ts`.
- Thinking levels: `off minimal low medium high xhigh max`: `src/format.ts`.
- pi-tui helpers `visibleWidth` and `truncateToWidth`: `src/footer.ts`.
- Extension statuses: the `setFooter` factory gets `footerData.getExtensionStatuses()`, so statuses
  are shown (open question 1 did not need the fallback).
- MCP: `RegisteredMcpServer` is `{ name, config, extensionPath }`; see limits below.

Still open:

- Anthropic and OpenAI API rate limit header names are ported from the previous footer extension and
  are not checked against live responses (`src/ratelimit.ts`). The Codex names match the Codex CLI
  parser (`codex-rs/codex-api/src/rate_limits.rs`); a live response is still unchecked.
- Manual checks in a real session: 80, 120 and 200 columns; branch switch within 1 s; `/compact`
  resets the bar to `?`; `/reload` shows no diagnostics.

## Known limits

- **MCP count.** pi exposes registered servers, not connection state. `⬡ N` counts servers from
  `pi.getMcpServers()` that are not `enabled: false`. Servers defined in `mcp.json` are not in that
  list and are not counted.
- **Cost, cache and context update one tick after `message_end`**, because pi persists the message
  after the handlers run.
- **Skills** are matched by path without following symlinks, and `~` paths are not expanded.
  Outside a git repository only the cwd's `.pi/skills` and `.agents/skills` count.
- **Immediate git refreshes** (session start, settle, HEAD change) ignore the throttle window; they
  never overlap a running refresh but coalesce into one rerun.
- **Rate limits** appear only for `anthropic` (subscription headers), `openai-codex` and `openai`.
  Anthropic and the OpenAI API show their most relevant window. Codex shows both plan windows, most
  used first, each with its own countdown (`◔ 5h 82% 1h 0m · 7d 40% 3d 0h`); a narrow line drops
  the less used one before anything else. Codex reads `reset-at` (Unix seconds), even when it is
  already past, and falls back to `reset-after-seconds` only when `reset-at` is missing or invalid.
  Values are not re-fetched: the countdown re-renders every 15 s while idle (every second during a
  run), and a Codex window disappears once its reset has passed, because its usage is no longer
  known. The idle check renders once after any reset since the previous check, so a late check
  (sleep, a stalled event loop) still hides the window. Anthropic and OpenAI API windows past their reset stay, without a
  countdown.
- **Widths.** A line that cannot fit even without droppable items truncates its left group with `…`.
- Statuses keep ANSI colour codes; the group is wrapped in `dim`, so a status that resets colours
  ends the dim early.
