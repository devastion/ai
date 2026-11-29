# vim-mode

Vim-style Normal and Insert modes for pi's prompt editor, plus Markdown and code highlighting of
the prompt text. Checked against `@earendil-works/pi-tui` **1.7.0**.

## Use

- The editor is on by default in TUI mode and starts in Insert mode.
- Press `Esc` to enter Normal mode. With nothing pending, `Esc` goes to pi and aborts a running agent.
- Run `/vim` to turn it off or on. The choice survives `/new` and `/reload`.
- If pi's editor internals change, the extension turns itself off with a warning.

## Supported

Motions `h l j k w b e 0 ^ $ gg G`, operators `d c y` with counts and text objects
(`iw aw i" a" i' a' i\` a\` i( i[ i{ i<` and aliases), shortcuts `x X D C s S Y`, insert keys
`i a I A o O`, paste `p P`, undo `u`, redo `Ctrl+r`. One unnamed register is synced with the
system clipboard on every `d`, `c` and `y`.

## Not supported

Pressing one of these in Normal mode cancels the pending keys and does nothing: Visual mode, `.`,
marks, macros, named registers, `/`, `f`, `t`, `;`, `,`, `%`, `~`, `r`, `J`, `>`, `<`, `ZZ`, `:`.

## pi-tui internals (pi-tui 1.7.0)

All private access goes through `src/internals.ts`. `checkInternals` verifies each item before the
editor installs.

| Internal | Why |
| --- | --- |
| `state.lines`, `state.cursorLine`, `state.cursorCol` | pi-tui has no public cursor setter. `setText` clears paste markers. |
| `scrollOffset`, `renderedVisibleLineCount`, `lastWidth` | Map rendered rows to buffer slices for highlighting. |
| `undo()` | Pops pi's own undo stack. |
| `wordWrapLine` (`dist/components/editor.js`) | Not in the package index. Maps visual lines to buffer lines. |

`preferredVisualCol` is not used, so `j` and `k` do not remember the column across short lines.
Run `npx vitest run agent/extensions/vim-mode/tests/internals.test.ts` after each pi upgrade.

## Guard indicator

The editor shows `GUARD OFF` on the top border when `guard/status/v1` reports `{ enabled: false }`.
The `guard` extension does not publish this event yet, so the label stays hidden until it does.

## Highlighting

Theme tokens: `mdHeading mdQuote mdListBullet mdCode mdCodeBlock mdCodeBlockBorder mdLink accent`
and `syntax*` for `js ts jsx tsx json sh nix python` fences. `!{command}` is coloured `accent`.
If highlighting throws, one warning appears and colours stay off for the session.

## Clipboard

`pbcopy`/`pbpaste` on macOS, `wl-copy`/`wl-paste` on Wayland, `xclip` otherwise. `pi.exec` has no
stdin option, so the extension spawns the tools itself (1 s timeout, 4 MiB limit). Failures are
silent and the internal register is used.
