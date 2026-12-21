# UI components: `apps/pi/lib/ui/`

Terminal UI building blocks for the pi extensions. Each component renders to
an array of ANSI strings for a given width, or is a `Component` class with
`render`, `handleInput` and `invalidate`, unless noted. Styling goes through
`styles(theme)` and glyphs through `glyphs()`, so the active theme and glyph
set (`nerd`, `unicode`, `ascii`) apply everywhere.

## 1. Overlay and window infrastructure

### `overlay.ts`
- **`overlaySizes`**: preset sizes. `dialog` (70% wide, 75% high, centred),
  `prompt` (70%, 40%), `viewer` (90%, 85%), `picker` (90%, 75%, top-centre).
- **`overlay<T>(ctx, options, build)`**: opens a modal over the pi UI and
  resolves with the value passed to `done`. Falls back to `options.fallback`
  on abort, timeout or when no UI is present. `blocked` marks the session as
  waiting on a question or permission while the overlay is open.
- **`hud(ctx, options, build)`**: a non-modal, anchored panel (for example
  top-right) that stays open until `close()` is called. Hidden when `visible`
  returns false for the current terminal size.
- **`forward`** (internal): wraps a view so `focused`, `handleInput`,
  `capturesViewportInput` and `dispose` reach the inner component.

### `scroll.ts`
- **`overlayRows(terminalRows, percent, margin)`**: height in rows for an
  overlay, clamped to leave a margin.
- **`scrollOffset(offset, selected, size, total)`**: the new top row that keeps
  the selected row visible.
- **`scrollThumb(window)`**: start and end rows of the scrollbar thumb, or
  `undefined` when everything fits.

### `frame.ts`
- **`frame(theme, width, rows, options)`**: draws a bordered panel. Variants are
  `box` and `bracket`. Options cover title, badge, footer (static or
  width-aware), tone, alignment and a scroll indicator. A `divider` row draws a
  horizontal rule.
- **`innerWidth(width, variant)`**: usable content width inside the frame.
- **`frameRows`**: the chrome height (2 rows) added by a frame.
- **`ruleLine` / `ruleRoom`**: a horizontal rule with one or two labels, and
  the room left for it.

### `layout.ts`
Text measurement and placement helpers used by every component:
- **`fit`**: truncates to width with an ellipsis; flattens newlines and tabs.
- **`sliceCells`**: slices by terminal cells and closes open styles and links.
- **`hardWrap`**: wraps a line at a width by grapheme.
- **`pad`, `center`, `spread`, `middle`**: alignment within a width.
- **`joinFitting(segments, width, separator)`**: joins segments and drops the
  low-priority ones that do not fit.
- **`split`, `columns(...)`**: divide a width into columns.

### `tokens.ts`
- **`glyphs(env?)`**: glyph set for the current environment. Covers borders,
  marks (`check`, `cross`, `alert`, `busy` frames), meter cells, the checkbox
  (`box.on`/`off`) and the ellipsis.
- **`withGlyphs(set, fn)`**: runs `fn` with one glyph set, then restores the
  previous one.
- **`usageLevels`**: warning at 75%, error at 90%.
- **`breakpoints`**: icon hiding below 56 columns, framed layout below 32.

### `style.ts`
- **`styles(theme)`**: named helpers: `tone`, `title`, `strong`, `accent`,
  `meta` (muted), `chrome` (dim).
- **`statusMark(theme, status, at?)`**: the status glyph for `running`,
  `done`, `failed`, `cancelled`, `skipped` and `incomplete`. The caller
  passes the time, so output is deterministic.
- **`outcomeStatus(outcome)`**: maps an outcome string (`ok`, `cancelled`,
  `not_executed`, `incomplete`, other) to a status.
- **`usageTone(percent)`**: success, warning or error colour for a usage value.
- **`gradient(theme, line)`**: colours a line with a shimmer sweep.

### `meter.ts`
- **`meter(cells, ratio, paint?)`**: a horizontal bar with half-cell
  resolution. Values outside 0–1 are clamped; NaN and undefined become 0.

## 2. Input components

### `text-input.ts`
- **`textInput(theme, invitation)`**: a one-line `Input` with a `>` prompt and
  a placeholder.
- **`inputRow(input, width, status?)`**: renders the input with an optional
  status at the right edge, such as "2 of 5". The input is the only row that
  takes the cursor.

### `multiline-input.ts`
- **`MultilineInput`**: a framed multi-line editor built on pi's `Editor`. The
  editor's own scroll markers are removed and the position is shown in the
  frame footer, so the layout does not change with length. Takes an optional
  maximum length.
- **`graphemeLength(text)`**: counts user-visible characters, for length limits.

### `input-dialog.ts`
- **`TextInputDialog`**: a framed prompt for one line, or several lines when
  `multiline` is set. Calls `done(value)` on submit and `done(undefined)` on
  cancel.
- **`inputDialog(ctx, title, options)`**: opens it as an overlay (`prompt`
  size) and resolves with the text or `undefined`.

### `key-hints.ts`
- **`KeyHint`**: a hint bound to a keybinding, to a fixed key, or plain text,
  with an optional priority.
- **`keyName(bindings, binding)`**: the display name of the first key for a
  binding (`esc`, `enter`, arrow glyphs, `pgup`, `pgdn`).
- **`hintText(...)`**: a one-line footer of hints. Hints with no bound key are
  omitted, so the footer never names a dead key.
- **`hintRows(...)`**: every hint on its own row, for the key sheet.
- **`printableKey(data)`**: decodes typed input as printable text, or
  `undefined`.

### `key-help.ts`
- **`helpRequested(data)`**: true when `?` is typed. Used only in views without
  a text field.
- **`keyHelp(theme, width, keys, hints)`**: a framed "Keys" sheet listing all
  hints, so keys dropped from a narrow footer are still reachable.

## 3. Dialogs and prompts

### `choice-dialog.ts` and `choose.ts`
- **`ChoiceDialog`**: a list of choices with a title. Supports single select
  (Enter selects), multi-select (Enter submits, with checkboxes), and an
  optional freeform row for a custom answer up to `customAnswerLimit` (2000
  characters). Returns `choice` with indices, optional `comment`, `custom`
  with text, or `cancel`.
- **`choose(ctx, title, choices, {multiple, freeform, signal})`**: opens the
  dialog as a `dialog` overlay. Cancels when the signal aborts.

### `confirm-dialog.ts`
- **`ConfirmDialog`**: a permission or confirmation prompt with a message and
  optional content. Can show a diff (`patch`) or plain text (`content`) above
  the answers. Answers default to `Deny` and `Allow once`, and can be replaced.
- **`confirmOverlay(ctx, title, message, options)`**: returns a boolean when
  no custom answers are given, or the chosen answer `value` when they are.
  Used for yes/no questions and for permission prompts.

### `question-flow.ts`
- **`QuestionFlow`**: asks several questions in order, each with a list of
  options, then shows a review step. The user can go back and change any
  answer before submitting. Returns the chosen indices, or `undefined` on
  cancel.
- **`questionFlow(ctx, questions, options)`**: opens the flow as an overlay.

### `palette.ts`
- **`Palette`**: a searchable list of named items (command, agent or prompt),
  each with a description, source and path. A preview pane sits beside the list
  when the terminal is wide enough. Actions: `insert`, `details` and `cancel`.
  Shows "No results" for an empty match.

### `picker.ts`
- **`Picker`**: a searchable single-select list. Matching is `substring` by
  default, or `fuzzy`. A `PickerMemory` keeps the filter and selected row, so
  reopening returns to the same place.
- **`inspectPick(ctx, title, items, options)`** (in `inspect.ts`): opens the
  picker as a `picker` overlay and resolves with the chosen value.
- **`inspectChoices(ctx, title, items, signal)`** (in `inspect.ts`): an async
  generator that repeats the picker, so the user can open a text view and
  return to the same row. Stops on cancel or abort.

### `inspect.ts`
- **`inspectText(ctx, title, text, format, options)`**: opens a `TextViewer`
  overlay. `text` can be a function of the keybindings, so the help text shows
  the real keys. Bidi controls are replaced so they cannot reorder the display.

## 4. Views

### `text-viewer.ts`
- **`TextViewer`**: a scrollable, read-only view of `plain`, `diff` or
  `markdown` text. Supports line navigation and paging, `g`/`G` for top and
  bottom, in-text search with match highlighting, and a scroll thumb. Markdown
  uses a theme-derived style set. Closes with `done()`.

### `wrapped-list.ts`
- **`ListCursor`**: selection and scroll state, with `move`, `reset`, `clamp`
  and `navigate(keys, data)` for the standard select keys.
- **`WrappedList`**: a list whose items can take several rows. Selection moves
  by whole item and the scroll offset counts physical rows. Supports an
  empty-state message and a checked state (`checked` sample in the gallery).

### `table.ts`
- **`table(theme, width, columns, rows, {selected, empty})`**: a plain-text
  table. Columns have a fixed width or `flex` (takes the remaining room) and an
  alignment. Pre-styled cells are not wrapped, so colours are not cut short.
  Shows an empty message when there are no rows.

### `run-rows.ts`
- **`runColumns`**: column set for the runs table: `OPERATION` (flex), `STATUS`
  (14) and `TIME` (8, right-aligned).
- **`outcomeText(theme, outcome, at?)`**: a status mark and the outcome in
  words, with underscores replaced by spaces.

### `task-rows.ts`
- **`taskRows(theme, width, tasks, now)`**: up to four task rows, sorted so
  running tasks come first, then failed, then the rest. Each row shows a status
  mark, the name and the elapsed time in seconds.
- **`activityFrame(theme, width, tasks, now)`**: the framed "Activity" panel
  used by the live HUD and the gallery. The badge shows how many tasks are
  running, and the footer points to `/runs`.

### `key-value.ts`
- **`keyValueRows(theme, width, rows)`**: label and value pairs in two columns.
  Keys take up to 40% of the width. Below 12 columns the pairs stack. Long
  values wrap under the value column.

### `status-row.ts`
- **`statusRow(width, segments)`**: a one-line status bar of segments separated
  by a dot. Segments that do not fit are dropped, not cut.

### `diff.ts`
- **`parseDiff(patch)`**: parses a unified diff into hunks with path and line
  numbers.
- **`styleDiff(theme, hunks)`**: applies syntax highlighting per language (from
  the file path) and marks the changed words in each line. Very large or
  mostly rewritten lines are not highlighted, to keep rendering fast.
- **`diffLayout` / `diffRows`**: lays out added, removed and context lines
  in a width, with a gutter for line numbers. Long lines are wrapped.

### `search.ts`
- **`occurrences(text, needle)`**: literal, case-insensitive match ranges in a
  text. Used by the viewer and the diff.
- **`findMatches(lines, query)`**: matches across lines, with line numbers.
- **`matchRanges(query, text)`**: exact substring ranges, or in-order character
  matches for fuzzy queries.
- **`markRow(...)`**: applies highlight styles to match ranges in a styled row.
  The current match gets a stronger style.

### `toast.ts`
- **`toast(ctx, message, level)`**: a notice. `info` shows for 2.8 s, `warning`
  for 5 s and `error` for 8 s. In TUI mode with enough width, notices stack in
  a top-right HUD. Otherwise they go to `ctx.ui.notify`, or to stderr when no
  UI is present. Every notice is also recorded.
- **`noticeBlock(theme, width, notice, room)`**: one framed notice, with the
  title set by level (`Notice`, `Warning`, `Error`). Long messages are cut
  with an "N more lines" note.

### `gallery.ts`
- **`samples`**: a catalogue of every component above, with states such as
  Default, Filtered, Empty, Overflow and Review. Used to check the look of each
  component in all states.
- Shares `activityFrame` and `ChoiceDialog` with the live code, so the samples
  show the real rendering.

## 5. Helpers and shared logic

- **`display-label.ts`**: `displayLabel(text)` cleans a title or label for
  display.
- **`index.ts`**: exports `displayLabel`, `inspectChoices`, `inspectPick`,
  `inspectText` and `statusRow`. Other components are imported from their own
  files.

## 6. Conventions

- Every render function takes a width and returns lines no wider than it. Text is
  cut with `fit`, never with raw `slice`.
- Colour comes only from `styles(theme)` and `statusMark`. Glyphs come only from
  `glyphs()`.
- Time is passed in as `now`. Components do not read the clock while rendering.
- Keys come from pi's keybindings (`tui.select.*`, `tui.input.*`,
  `tui.editor.*`) and are shown in hints from the same bindings, so the footer
  matches what the key does.
- Dialogs resolve once. Cancel returns each component's cancel value
  (`cancel`, `undefined`, or `false`).
