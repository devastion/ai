# swatches

Shows hex colours in assistant replies as swatches: the colour code on a background of that colour.
The change is display-only. The session and the model context keep the original text.

## Behaviour

- Matches `#RGB`, `#RRGGBB` and `#RRGGBBAA`. The alpha digits stay in the text but do not change the swatch colour.
- Skips `/#abc`, `&#123;`, `##`, `#fade-in`, `](#abc)` link targets, and 3-digit numbers such as `#123`.
  A 3-digit match needs a hex letter or three identical digits.
- Works in prose, inline code, fenced code blocks and while streaming.
- Text colour is black when luma is 140 or more, otherwise white. Only foreground and background
  are reset (`39;49`), so bold and italic survive.

## Colour support

The extension asks pi-tui (`getTerminalColorMode()`). It checks `COLORTERM`, `TERM`, known terminals
and the `PI_TRUE_COLOR` override. Without 24-bit colour, Markdown is not changed.

## Verified (pi 1.7.0)

`tests/render.test.ts` renders through pi's Markdown component. The escape codes reach the output
unchanged in prose, inline code, and fences without a language, with an unknown language, and
with `css` or `js`. Inside code, the rest of the span returns to the terminal default colour after a
swatch. This is cosmetic.

## Limits

- While streaming, `#ff8` is a swatch and `#ff88` is not. The swatch can flicker as digits arrive.
- Not verified: `copy-code` interaction (copied code stays free of escape codes). Check it by hand.
