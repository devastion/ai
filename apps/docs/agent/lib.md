# Helpers (`lib/`)

`apps/pi/lib/` holds helpers shared by global extensions, domain extensions,
scripts and evals. `apps/pi/lib/ui/` holds the TUI components.

Import components from their own file. The `lib/ui/index.ts` barrel exports
only `displayLabel`, `statusRow` and the `inspect*` functions.

## Core helpers

| Module                            | Purpose                                                                                      | Main exports                                                                                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `bounded-stream.ts`               | Keeps the start and end of a long output stream within a byte budget.                        | `BoundedStreamBuffer`                                                                                                    |
| `budget.ts`                       | Estimates the token cost of loaded tools and skills for `/doctor budget`.                    | `budgetReport`                                                                                                           |
| `command-palette.ts`              | Opens the command palette overlay.                                                           | `openCommandPalette`                                                                                                     |
| `completions.ts`                  | Argument completion for slash commands.                                                      | `completeArgs`                                                                                                           |
| `packages/resources/discovery.ts` | Scans `domains/` and `apps/pi/extensions/`. Validates names, symlinks and `requires`.        | `discoverResources`, `entryPoint`, `extensionPath`, `resourceKinds`                                                      |
| `document.ts`                     | Reads a named project document and parses its arguments.                                     | `readDocument`, `documentArgs`                                                                                           |
| `events.ts`                       | Typed event-bus names and request helpers for sandbox, SSH, checks, subagents and playbooks. | `sandboxMode`, `sshWorkspace`, `isSshRouted`, `subagentStarted`, `subagentFinished`, `playbookReview`, `observeRpcInput` |
| `packages/shared/json.ts`         | Type guard and safe JSON object reader.                                                      | `isRecord`, `asRecord`, `readJsonObject`                                                                                 |
| `model.ts`                        | Traced extension model calls, one-shot text requests and masked recent conversation.         | `traceModel`, `requestText`, `recentConversation`                                                                        |
| `overflow.ts`                     | Stores large tool output and registers `context_search` and `context_get`.                   | `installOverflow`, `overflowEvent`                                                                                       |
| `package-report.ts`               | Builds the `/packages` report.                                                               | `packageReport`                                                                                                          |
| `path.ts`                         | Resolves tool paths, checks containment and masks private path components.                   | `resolveToolPath`, `isPathWithin`, `privatePath`                                                                         |
| `permissions.ts`                  | Approval decisions, denial prompts, `!` command checks and YOLO state.                       | `effectiveBash`, `denial`, `checkUserBash`, `yoloQuery`                                                                  |
| `profiles.ts`                     | Tool and skill visibility profiles, not authorization.                                       | `profileNames`, `selection`, `installProfiles`                                                                           |
| `secrets.ts`                      | Redacts credential-like text and data. Masks session output.                                 | `redact`, `redactData`, `sessionMask`, `maskedBash`                                                                      |
| `shell-summary.ts`                | Describes a read-only shell command in words. For display, never for permission decisions.   | `describeShellCommand`                                                                                                   |
| `skill-checks.ts`                 | Static checks of repository skills and `source.json`, for `/doctor skills`.                  | `inspectSkills`                                                                                                          |
| `stash.ts`                        | Stores and restores prompt drafts.                                                           | `stashDraft`, `listStashedDrafts`, `consumeStashedDraft`, `swapStashedDraft`                                             |
| `subagent-agents.ts`              | Finds and resolves subagent definitions.                                                     | `agentNames`, `resolveAgent`, `validAgentName`                                                                           |
| `text.ts`                         | Duration formatting and text cleanup.                                                        | `formatDuration`, `cleanText`                                                                                            |

Notes:

- Build and link use `packages/resources/discovery.ts` with `domains/registry.ts`.
- `shell-policy.ts` parses for enforcement. `shell-display.ts` only supports display summaries.
- `rename.ts` holds single-use plans and queues exact replacements. `ssh-transport.ts` handles SSH execution and transfer checks.
- `subagent-agents.ts` looks for agents in trusted project `.pi/agents/`, then
  the agent directory's `agents/`, then enabled domains.
- `subagent-agents.ts` refuses the names `subagent`, `subagents_enable` and
  `bg_wait` as delegation tools inside an agent definition.
- `permissions.ts` and `secrets.ts` are used by most extensions that touch
  shell output or tool arguments.

## TUI components

Every surface is built from the same few primitives, so the header, the
status line, dialogs and viewers share one look.

### Primitives

| Module               | Exports                                                                       | Purpose                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `tokens.ts`          | `glyphs`, `withGlyphs`, `glyphSetNames`, `breakpoints`, `usageLevels`         | Every glyph the UI draws, in three sets, and the shared thresholds. `withGlyphs` sets the glyph set for one synchronous call. |
| `style.ts`           | `styles`, `statusMark`, `outcomeStatus`, `usageTone`, `gradient`              | Theme colours by meaning. `statusMark(theme, status, at?)` animates the running mark from the caller's time.                  |
| `layout.ts`          | `fit`, `pad`, `center`, `spread`, `middle`, `joinFitting`, `split`, `columns` | Width arithmetic. Each function returns text that fits the width it was given.                                                |
| `frame.ts`           | `frame`, `ruleLine`, `innerWidth`, `ruleRoom`, `divider`, `frameRows`         | The rounded box, the bracket and the labelled rule.                                                                           |
| `meter.ts`           | `meter`                                                                       | A bar with half-cell resolution.                                                                                              |
| `scroll.ts`          | `overlayRows`, `scrollOffset`, `scrollThumb`                                  | Scroll state for overlays.                                                                                                    |
| `diff.ts`            | `parseDiff`, `styleDiff`, `diffRows`                                          | A patch with line numbers, syntax colours and changed words.                                                                  |
| `list.ts`            | `ListCursor`, `listRows`                                                      | Compact selectable rows: markers, checkboxes, status marks, descriptions.                                                     |
| `wrapped-list.ts`    | `WrappedList`                                                                 | Wrapped selectable choices and picker results with physical-row scrolling.                                                    |
| `key-hints.ts`       | `hintText`, `keyName`, `printableKey`                                         | Key hints that follow remapped bindings and drop by priority.                                                                 |
| `text-input.ts`      | `textInput`, `inputRow`                                                       | A one-line input styled like the rest.                                                                                        |
| `multiline-input.ts` | `MultilineInput`                                                              | Pi Editor-backed multiline prompt with expanded-paste retrieval and optional limit.                                           |
| `overlay.ts`         | `overlay`, `hud`, `overlaySizes`                                              | Opens a modal or a passive overlay. Handles abort, timeout, focus and size.                                                   |
| `display-label.ts`   | `displayLabel`                                                                | Sanitizes text for a single label.                                                                                            |
| `status-row.ts`      | `statusRow`                                                                   | One row of facts, compacted and dropped by priority.                                                                          |
| `table.ts`           | `table`                                                                       | Aligned columns with one flexible column and an optional selection marker.                                                    |
| `key-value.ts`       | `keyValueRows`                                                                | Aligned key and value rows; values wrap under their column.                                                                   |
| `task-rows.ts`       | `taskRows`                                                                    | Activity HUD rows: running, failed and recently finished tasks.                                                               |
| `search.ts`          | `findMatches`, `markRow`                                                      | Literal, case-insensitive search and match styling for the text viewer.                                                       |

### Components

| Module                                      | Exports                                                                | Used by                                    |
| ------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------ |
| `choice-dialog.ts`, `choose.ts`             | `ChoiceDialog`, `choose`                                               | `ask`, the editor, Git and QA commands     |
| `confirm-dialog.ts`                         | `ConfirmDialog`, `confirmOverlay`                                      | Permissions, `refactor`, `/commit`         |
| `input-dialog.ts`                           | `TextInputDialog`, `inputDialog`                                       | `/feature` and `/evals`                    |
| `text-viewer.ts`, `picker.ts`, `inspect.ts` | `TextViewer`, `Picker`, `inspectText`, `inspectPick`, `inspectChoices` | Reports, diffs and pickers across commands |
| `palette.ts`                                | `Palette`                                                              | `/palette`                                 |
| `toast.ts`                                  | `toast`                                                                | Most extensions                            |
| `gallery.ts`                                | `samples`                                                              | `/ui-preview` and the tests                |

### Conventions

- **Frames.** A box has its title in the top border, a short fact such as a
  position at the right of it, and key hints in the bottom border. A scrolling
  list draws its scrollbar on the right border. Below 7 columns a box drops
  its borders and shows the content alone.
- **Colour.** Take colours from `styles(theme)`, not from `theme.fg` directly.
  Apply styles side by side. Do not nest them: the reset that ends the inner
  colour also ends the outer one.
- **Width.** Build rows with `layout.ts` and `frame.ts`. Do not add up column
  widths by hand.
- **Glyphs.** Take every glyph from `glyphs()`, so the three sets stay
  complete. `PI_GLYPHS` selects the set:

  | Value            | Draws                                                                      |
  | ---------------- | -------------------------------------------------------------------------- |
  | `nerd` (default) | Box drawing, braille meters and Nerd Font icons.                           |
  | `unicode`        | The same without the private-use icons. Labels such as `ctx` replace them. |
  | `ascii`          | `+-\|` borders, `>` marker, `...` and a `#=-` meter.                       |

  Without `PI_GLYPHS` the set is `nerd`. It falls back to `ascii` when `TERM`
  is `linux` or when `LC_ALL`, `LC_CTYPE` or `LANG` names a locale that is not
  UTF-8.

- **Keys.** Lists move with the `tui.select.*` bindings, and with `g`, `G`,
  `Home` and `End` where there is no text input. In a filter, printable keys
  always type. The text viewer searches with `/`, steps through matches with
  `n` and `N`, and jumps between diff hunks with `[` and `]`.
- **Scrolling.** pi-tui's `ScrollView` is clipped by the fullscreen layout
  pass, which overlays do not go through. Overlays keep their own offset with
  `scroll.ts`. Wrapped choices and picker rows use `WrappedList` to track
  logical selection separately from physical rendered-row offsets.
- **Multiline prompts.** `MultilineInput` delegates editing, paste and expanded
  paste retrieval to Pi's `Editor`. That editor limits its visible text to 30%
  of terminal rows (minimum five); the overlay must leave room for its borders
  and frame. It does not provide a public fullscreen-height override.

### Check a change

`/ui-preview` renders each sample in `gallery.ts` from the real component.
Press `g` to switch the glyph set. Add a sample for a new component or state. The tests render the same samples.

## Other modules

| Module                          | Purpose                                                                                                           |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/pi/config/mcp.ts`         | MCP server definitions. See [Configuration › MCP](./configuration.md#mcp). Nothing in this repository imports it. |
| `apps/pi/config/keybindings.ts` | Keybinding overrides, serialized to `keybindings.json`.                                                           |
| `apps/pi/instructions/`         | `AGENTS.md` and `APPEND_SYSTEM.md`, copied to the export root.                                                    |

## Tests

`apps/pi/tests/` covers installation, permissions, local and simulated remote writes, delegation, telemetry and the editor. The table focuses on the UI and Vim fixtures.

| File                    | Checks                                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui/invariants.test.ts` | Every gallery sample at widths 0–200, in all three glyph sets: no line is wider than its width or holds a control character. ASCII glyphs draw only ASCII, a second render is identical, and dialogs stay within their rows. |
| `ui/fuzz.test.ts`       | Seeded random keys typed into every sample that takes input: no exception, and the same limits hold after each key.                                                                                                          |
| `ui/pictures.test.ts`   | A text picture of each sample at 80 columns, kept in `ui/__pictures__/`.                                                                                                                                                     |
| `vim/vim.test.ts`       | The prompt against Neovim, for every case in `vim/cases.ts`.                                                                                                                                                                 |
| `vim/prompt.test.ts`    | Keys only the prompt has: the leader, the reader shortcuts, history and the system clipboard.                                                                                                                                |

A sample added to `gallery.ts` is covered without a new test. Run
`pnpm run test -u` to accept an intended change to a picture, and read the diff.

### Vim cases

`vim/cases.ts` lists buffers and keys, not results. `pnpm run test:record` types
every case into a clean Neovim and writes what it ends on to `vim/golden.json`.
Recording needs `nvim` on the `PATH`; `pnpm run test` does not. Record again
after changing `cases.ts`.

A case where the prompt differs from Neovim fails unless a rule in
`vim/divergences.ts` names the difference. Those cases are pinned in
`vim/known-differences.txt`, which is also the list of what the prompt does
differently. A rule that no longer matches a difference fails, so the list
shrinks as the prompt is fixed.
