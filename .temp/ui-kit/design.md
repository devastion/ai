# UI kit (`@devastion/ui`)

Settled in a grilling session. Term: **UI kit** (GLOSSARY.md).

## What it is

- `packages/ui`, package `@devastion/ui`: a library, not an Extension. Not a dependency of `@devastion/plugins`, not in
  `agent.config.ts`. Extensions depend on it with `workspace:*`.
- Scope: consistent menus and dialogs, capabilities the built-ins lack, and shared display helpers.
- No Options (`extensions.json`). Keys come from Pi's keybindings, colours from the active theme.
- Exact peer dependencies: `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` (add `pi-tui` to the
  workspace catalog at the pinned release; add a step to the sync-upstream skill). Extensions using the kit carry the
  same peers.

## Entry points

| Entry                   | Exports                                                      |
| ----------------------- | ------------------------------------------------------------ |
| `@devastion/ui/dialogs` | `createDialogs` → `select`, `multiSelect`, `confirm`, `input`, `editor`, `wizard` |
| `@devastion/ui/views`   | `scrollView`                                                 |
| `@devastion/ui/display` | `statusText`, `widgetLines`, `keyHints`, `truncate`          |

No `.` entry.

## Dialogs

- `const dialogs = createDialogs(pi, source)` once per extension; then `dialogs.select(ctx, { ... })`.
- Every dialog emits `user:blocked` `{ source, summary }` before waiting. Callers drop their hand-written emits.
- Options object: `title`, optional `body` (wrapped, muted, scrollable when long), `signal`.
- `select<V extends string>(ctx, { title, body?, options: [{ value, label, description? }], other?, signal? })`
  resolves to `{ value }`, `{ other: string }` or `undefined` (cancel or abort). `multiSelect` resolves to
  `{ values, other? }` or `undefined`. `confirm` resolves to `boolean`.
- `other: { label?, prompt? }` adds a final item that opens an inline text field in the same dialog.
- Built on upstream `pi-tui` components shown through `ctx.ui.custom()`.

### Fallbacks (when `custom()` returns `undefined`, e.g. RPC)

| Kit call      | Fallback                                                           |
| ------------- | ------------------------------------------------------------------ |
| `select`      | built-in `select`; descriptions appended to labels, body to title  |
| `multiSelect` | repeated `select` with "Done"                                       |
| `wizard`      | one question after another, then a final `confirm`                 |
| `scrollView`  | `notify` with the text truncated                                   |
| other         | built-in `select` item, then built-in `input`                      |

With no UI (`!ctx.hasUI`) the caller decides, as today.

## Keys

- Pi's rebindable `tui.select.*` keys, plus `j`/`k`, `g`/`G`, `1`–`9` to pick, Space to toggle in `multiSelect`.
- Esc always cancels. In text fields no letter navigates.

## Theme

Theme tokens only (`theme.fg('accent' | 'muted' | 'warning' …)`); no hardcoded colours.

## Migration

- safety-gate: `select` with typed values and the rule list as `body`; drop its `user:blocked` emit.
- plan-mode: `select` and `editor`; status through `statusText`.
- question: `select`/`multiSelect` with `other`; drop its `OTHER`/`DONE` handling and `user:blocked` emit. The tool
  accepts `questions: Question[]` and uses `wizard` for more than one; single questions behave as today. Update the
  tool description and `tools/harness/test/question.e2e.ts`.
- todo: `widgetLines`.
- notify: assumption: it keeps listening for `user:blocked`; it takes the event name from the kit if the kit exports it,
  else unchanged.

## Enforcement

Oxlint rule `ui/no-direct-dialogs` (in `lint/`): forbids `ctx.ui.select`, `confirm`, `input`, `editor`, `custom` in
`packages/**` except `packages/ui`. `notify`, `setStatus`, `setWidget` stay allowed.

## Tests (approved)

`packages/ui/tests/`, run by `vp test`:

1. Keys: `j`/`k`/`g`/`G`, digits, Space, Esc; letters typed into a text field do not navigate.
2. Rendering: each line fits the width; theme tokens only.
3. Fallbacks: each mapping above against a stub `ctx.ui` whose `custom()` returns `undefined`.
4. Announcements: `user:blocked` emitted once per dialog.

Harness e2e suites (json mode, no UI) keep covering the migrated extensions' no-UI paths.

## Docs

`packages/ui/README.md` (API, key map); list the kit in `packages/README.md`; point the add-extension skill's
references at it for user interaction.

## Order

Each step its own commit, only with approval.

1. Kit, unit tests, docs. Check: `vp test`, `vp run check`.
2. Migrate safety-gate, plan-mode, question, todo, notify one at a time. Check: `vp run build`,
   `vp run @devastion/harness#test:e2e`.
3. Lint rule. Check: `vp run check` reports no violations.
4. `.agents/skills/build-and-verify/scripts/run.sh`.
