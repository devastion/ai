# @devastion/vim

Vim mode: modal editing of the prompt. Compiled into the agents that list `vim` in `apps/agents/agent.config.ts`. The
design follows [pi-vim](https://github.com/lajarre/pi-vim) (MIT), written from scratch for this repo.

- Entry: `src/index.ts` installs the editor; `src/editor.ts` is the Pi editor subclass (input routing, mode label,
  cursor shape, Visual highlight).
- Logic with no Pi dependency: `src/engine.ts` (modes, counts, operators, registers, undo, repeat), `src/motions.ts`,
  `src/objects.ts`, `src/text.ts`.
- Options: `src/config.ts`, key `vim` in `extensions.json`: `cursorShape` (default `true`) switches the terminal
  cursor between a bar in Insert mode and a block in the other modes.
- Reaches the editor's private `state` and `layoutText()` without a fork patch (see
  [Extension internals](../development/internals)).

The prompt starts in Insert mode, where Pi's own keys apply. The mode shows in the editor's bottom border (`INSERT`,
`NORMAL`, `VISUAL`, `V-LINE`, plus the keys of a pending command such as `2d`).

## Modes and Pi's keys

| Key                                  | Insert                                       | Normal                                      | Visual and V-Line                |
| ------------------------------------ | -------------------------------------------- | ------------------------------------------- | -------------------------------- |
| `Esc`                                | Go to Normal (Pi's while autocomplete shows) | Pass to Pi (interrupt) when nothing pending | Leave Visual                     |
| `Enter`                              | Pi submits                                   | Pi submits, then back to Insert             | Ignored                          |
| Pi app shortcuts (`Ctrl+P`, …)       | Pi                                           | Pi, cancelling a pending command            | Pi, cancelling a pending command |
| `Ctrl+D` on an empty prompt          | Pi exits                                     | Pi exits                                    | Pi exits                         |
| `Up` / `Down` on the first/last line | Pi prompt history                            | Pi prompt history                           | Move the cursor                  |
| Other keys Vim does not handle       | Pi                                           | Ignored                                     | Ignored                          |
| Bracketed paste                      | Pi                                           | Inserted at the cursor, stays in Normal     | Leaves Visual, then inserted     |

## Keys

- **Counts** (up to 9999) go before a command or an operator's motion: `3dw`, `d2w`.
- **Move:** `h j k l` (and the arrow keys, `Backspace` for `h`), `w b e W B E`, `0 ^ $`, `gg G` (`5G` goes to line 5),
  `f F t T` with `; ,`, `%`, `{ }`. `j`/`k` move by logical line and keep the column.
- **Operators:** `d c y`, doubled for lines (`dd`, `cc`, `yy`), with any motion or text object. `cw` acts like `ce`.
- **Shorthands:** `x X D C s S Y`.
- **Insert:** `i a I A o O`.
- **Edit:** `p P`, `r{char}`, `J`, `~`.
- **Text objects** (after an operator, or in Visual): `iw aw iW aW`, quotes (`i" a" i' a' i\` a\``), brackets
  (`i( a( ib`, `i{ a{ iB`, `i[ a[`, `i< a<`). Counts are ignored on text objects.
- **Undo and repeat:** `u`, `Ctrl+R`, `.`.
- **Visual:** `v`, `V`, motions and text objects extend the selection; `o` swaps ends; `d x D X`, `y Y`, `c s C S R`,
  `p` (replace with the register), `r{char}`, `~`.

There is one unnamed register. Not implemented: the ex line, the OS clipboard, scrolling keys, macros, search, block
Visual, marks, indent operators, counts on insert commands, and repeating Visual commands with `.`.

<!--@include: ../.vitepress/options/vim.md-->
