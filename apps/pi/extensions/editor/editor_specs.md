# Editor extension spec

Status: derived from the current source (`apps/pi/extensions/editor/`, about 5.2k lines).
Where the spec states intent that the code does not clearly show, it is marked **Open**.

## 1. Purpose

Give the pi prompt a modal (Vim-style) editor and a read-only transcript reader, so the
user can edit, search, yank and reuse session content without leaving the TUI. The
extension must not send, persist or expose content beyond what the user asks for, and must
mask secrets in everything it displays or copies.

Entry point: `index.ts` `export default function editor(pi)`.

## 2. Scope

In scope:

- Modal prompt editing (NORMAL, INSERT, VISUAL, V-LINE, V-BLOCK, pending leader).
- Transcript reader overlay (`/vim` command and `g…` / `[…` / `]…` shortcuts).
- Per-block cell actions (copy, insert, quote, prepare `!` command, open in Neovim).
- Fullscreen live cells with per-cell buttons (`live-cells.ts`).
- Clipboard, registers, draft stash, prompt history picker.

Out of scope:

- Pi's built-in editor behavior outside the modal layer (delegated to `previous` or
  `CustomEditor`).
- Session storage, model calls and the transcript data itself (read-only consumers).
- Neovim itself; the extension only launches it with restricted arguments.

## 3. Modules

| Module | Responsibility |
| --- | --- |
| `index.ts` | Wiring: editor factory, commands, session events, draft/overlay state, leader actions |
| `adapter.ts` | `attach()` binds the modal layer to a pi editor (`PromptEditor`) |
| `prompt.ts` | `connectPrompt()`: NORMAL/INSERT/VISUAL key handling, undo/redo, search, put |
| `keys.ts` | `Keys` count/register/operator/prefix grammar; `Registers` store |
| `text.ts` | `Text`: offsets, rows, motions, text objects, `search()` |
| `operations.ts` | Operator ranges, splice, register put, put size limit |
| `reader.ts` | `Reader` component: scrollable, foldable transcript view |
| `reader-mode.ts` | `connectReader()`: reader key handling, visual, search, marks, jumps |
| `transcript.ts` | Builds `Block`s from session entries, live messages and partial tools; masks text |
| `cells.ts` | Splits a block into `Cell`s (code, table, file, tool, group, …); motions; TSV/CSV |
| `actions.ts` | Per-cell action list (`actionsFor`) |
| `action-menu.ts` | `ActionMenu` component for `ga` |
| `live-cells.ts` | Fullscreen overlay buttons on rendered messages |
| `live-transcript.ts` | Tracks in-flight messages, tool partials, streaming ids, turn times |
| `clipboard.ts` | Local/native clipboard read and write with size and time limits |
| `neovim.ts` | Launches `nvim` on a workspace file or a temporary snippet |
| `chrome.ts` | Mode badge and prompt label |

## 4. Behavior

### 4.1 Prompt modal

- **P1** The prompt starts in INSERT. `Esc` moves to NORMAL; `i`, `a`, `o`, etc. return to INSERT.
- **P2** Counts (`0`–`9999`), registers (`"x`, `"+`, `"X` append) and operators (`d c y gu gU > < =`) compose as in Vim. A count before and after an operator multiplies.
- **P3** `d`, `c`, `y` write to the unnamed register `"` (`Registers.write`). Uppercase named registers append to the lowercase one. `"+` targets the system clipboard and does not touch `Registers`.
- **P4** Operations on the draft are undoable (`u`) and redoable (`Ctrl+r`). History is capped at 200 snapshots. Any new edit clears redo.
- **P5** `.` repeats the last change, including an INSERT transaction and a put.
- **P6** `f F t T` search within the line; `;` and `,` repeat the last find (`prompt.ts` ~L875). `/` and `?` search the draft with `n`/`N`.
- **P7** `Space` is a leader. `Space Space` opens the command palette. An unknown second key cancels the leader and does nothing.
- **P8** A put that would exceed `putLimit` (1 MiB) is refused with a warning. The draft is unchanged.
- **P9** Visual selections record `lastVisual`, so `gv` reselects the last visual range with its shape (`prompt.ts` ~L811).

### 4.2 Transcript reader

- **R1** `/vim` and each `g…`/`[…`/`]…` shortcut open the reader as an overlay (80% height, 94% width). It is only available in TUI mode and when no other reader or Neovim session is active.
- **R2** `q` or `Esc` closes the reader with no insertion.
- **R3** Yanks in the reader (`y`, `p`, `P` for register put) return a `Register` to the prompt through `put()`. The insert is applied only if the prompt is unchanged since the reader opened: same value, same cursor, same editor factory, same branch version. Otherwise the user sees "The prompt changed; the yank was not inserted."
- **R4** Folds (`za zo zc`) and fold-aware motions use the visible block set. Unfolded and folded buffers are cached by block list identity.
- **R5** Marks (`m`) and jumps (`` ` ``, `Ctrl+o`, `Ctrl+i`) use `ReaderHistory` per session leaf. Switching the session tree (`session_tree`) closes the reader and bumps `branchVersion`.
- **R6** Shortcuts:
  - `gr` open; `g/` open with search prompt; `ga` action menu for the cell under the cursor.
  - `gm` / `gM` jump to last assistant / user message; `ge` to last error tool.
  - `gt` jump to last tool call; `gy` copy last assistant message.
  - `gc` copy last code block of the branch; `gp` insert it into the prompt (refused if it starts with `!` into an empty prompt, see S4).
  - `[m ]m [t ]t [c ]c [e ]e` move to previous/next message, tool, code, error.
- **R7** `Ctrl+C` while a turn is running aborts the agent and keeps the reader open (`reader.ts` ~L165). When idle, `Ctrl+C` is not consumed by the reader.

### 4.3 Cells and actions

- **C1** Each block is split into cells. `actionsFor` returns the actions valid for that cell kind. Keys are unique within a cell.
- **C2** Copy actions write `plainText`-cleaned text (control characters removed, tabs expanded to four spaces) through `Clipboard.write`.
- **C3** Insert actions (`p`, `q`, `u`, `?`) write into the prompt. Insert in the reader replaces an empty draft; a non-empty draft refuses insertion with "Clear or stash the draft first."
- **C4** `Prepare ! command` (`r`) and `Prepare !! command` (`R`) are hidden when the command matches `redactionMarker`. A prepared command never auto-submits.
- **C5** Table exports (`t` TSV, `c` CSV) and Markdown source (`m`) are exact copies of the table rows.
- **C6** Patch cells offer `d` (copy patch) and `f` (open affected file) only when the path parses from a `+++` header.
- **C7** `A` copies the whole assistant response only when the cell is not already the full assistant block. `q` quotes each line with `> ` and a trailing newline.

### 4.4 Neovim

- **N1** Only workspace files are opened: `resolveToolPath` must place the file under `cwd`, the realpath must still be under the realpath of `cwd`, the file must not be a private path (`privatePath`), and it must be a regular file.
- **N2** The line number must be a safe integer `≥ 1`.
- **N3** Neovim starts with `--clean -n -i NONE --cmd "set nomodeline"`, so workspace modelines do not run. Snippets are written to a fresh `mkdtemp` directory with mode `0600`, opened read-only (`-R`) and the directory is removed afterwards.
- **N4** Only one Neovim session runs at a time (`editing` flag). The TUI is stopped while Neovim runs and restarted afterwards, if the session is still active.
- **N5** Local file opening is refused with a warning when `isSshRouted(pi.events)` is true.

### 4.5 Clipboard

- **K1** Reads and writes are limited to 1 MiB and 1.5 s. Over-limit or timed-out operations produce "Local text clipboard unavailable." and resolve to no value / `false`.
- **K2** Platform selection: macOS uses `pbcopy`/`pbpaste`; Wayland uses `wl-copy`/`wl-paste`; X11 uses `xclip`; otherwise the native clipboard from `@earendil-works/pi-tui` is used.
- **K3** **Open:** `read()` prefers the local command over the native clipboard, while `write()` prefers the native `setText` over the local command. Confirm this asymmetry is intended. If it is not, both should use the same order.

### 4.6 Transcript masking

- **M1** Every block's text, tool command and tool input is passed through `sessionMask(pi.events).mask` before display or copy. Masking applies to live and partial content as well as saved entries.
- **M2** Tool inputs are re-serialised as JSON after masking. If serialisation fails, `input` is `undefined`, not the raw value.
- **M3** Copy and insert actions operate on masked text. Nothing in the reader exposes the unmasked value.

### 4.7 Live cells (fullscreen)

- **L1** Active only when `pi.getSettings().tuiMode === 'fullscreen'` and `ctx.mode === 'tui'`.
- **L2** Buttons are drawn only on messages resolved through `resolve`. Clicking a button runs `actionsFor(cell)` for that key.
- **L3** Copy feedback is shown on success; failure shows "Could not copy to clipboard."
- **L4** Insert in live cells replaces the prompt text (`setEditorText`) with the action's text, or `! text` for prepare.
- **L5** **Open (defect candidate):** live-cell insert (`index.ts` ~L407–411) overwrites the current editor text without the "Clear or stash the draft first" check used by the reader (`index.ts` ~L180). A non-empty draft can be lost. Required: refuse or confirm when the draft is non-empty, except where the user explicitly asked to replace it.

### 4.8 Session and lifecycle

- **S1** `session_start` (TUI only) installs the editor factory and the `/vim` command. Reinstalling replaces the previous live-cells hook.
- **S2** `session_tree` bumps `branchVersion`, closes any open reader, swaps the reader history per leaf and clears live state.
- **S3** `session_shutdown` clears draft, registers, histories, live state and restores live cells. No timers or processes are left behind.
- **S4** Pasting or inserting text starting with `!` into an empty prompt is refused unless it came from an explicit prepare action.
- **S5** A non-TUI editor is not replaced. If the existing editor is not a `PromptEditor`-compatible host, one warning is shown once per factory.
- **S6** Stash (`stash`) saves the draft via `lib/stash.ts` and clears the prompt only if the prompt still holds the same value. Restore (`[s`/`]s`) refuses when the prompt has content. `stashBrowse` consumes the chosen draft.
- **S7** `history` lists the session's user prompts (masked) and replaces the draft on choose. It refuses when the draft is non-empty.
- **S8** `usage` reports tokens over the model's context window, or "Context usage unavailable."

## 5. Acceptance criteria

Each criterion is checkable through the existing harness (`apps/pi/tests/vim/`, `apps/pi/tests/ui/`) or a new unit test on the named module.

1. Keys in `cases.ts` produce the golden states in `golden.json`. (`vim.test.ts`)
2. Every divergence from Vim is listed in `known-differences.txt` and still matches a rule. (`vim.test.ts`)
3. `Keys.feed` returns the documented `Command` for count × operator × register combinations, for example `"A` append and `2d3w` (add as cases if not already covered).
4. `put` above 1 MiB leaves the draft unchanged and calls `warn`. (`prompt.test.ts`)
5. A reader yank is not inserted when the prompt changed while the reader was open (R3).
6. `openNeovim` rejects a symlink that resolves outside `cwd`, a private path, a directory, and a line `< 1`, and never spawns `nvim`.
7. `openNeovim` snippet files are `0600`, live under `pi-vim-*`, and are removed after exit, including after a non-zero exit.
8. `clipboard.write` returns `false` and notifies for payloads over 1 MiB.
9. `Prepare !` / `!!` actions are absent for commands matching `redactionMarker`.
10. Masking: a secret in a tool input, tool command, message text or live partial does not appear in any cell text, action copy, or prompt insert. (`transcript.ts` tests with `sessionMask`)
11. Live-cell insert with a non-empty draft does not overwrite it silently (L5). **Currently failing by reading the code; add a test first.**
12. `session_tree` closes an open reader and restores per-leaf history on return.
13. `session_shutdown` leaves no live-cell hook, reader overlay or Neovim session.

## 6. Non-functional requirements

- **NF1** No network access. Clipboard and Neovim are the only external processes.
- **NF2** Every external call has a timeout (clipboard 1.5 s; Neovim has no timeout, by design, because it is interactive).
- **NF3** Rendering must not block on large transcripts: unfolded and folded `Buffer`s are cached by block identity.
- **NF4** Undo history is bounded (200 entries). Registers are in memory only and are dropped at shutdown.
- **NF5** Code follows the project rules: strict TypeScript, ESM, `node:` imports, `.ts` extensions, `import type`.

## 7. Open questions

1. K3: intended order of clipboard read and write sources (see 4.5).
2. L5: should live-cell insert ask before replacing a non-empty draft, or refuse like the reader?
3. `gc` / `gp` ignore the count argument. Intended?
4. `count` is passed to `open()` but only used for `[`/`]` motions. Confirm no other shortcut should honour it.

## 8. Verification

- Typecheck: `pnpm run typecheck` (from `~/Projects/ai`).
- Tests: `pnpm test` (vim and UI suites above).
- Lint: `pnpm run lint:check`.
- Not yet run for this document. The defect candidate in L5 is from reading the code and has not been reproduced.
