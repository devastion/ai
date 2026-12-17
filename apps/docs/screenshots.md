# Terminal screenshots

The screenshots in `apps/docs/screenshots/` are captured from a real Pi session
rendered in a headless terminal. They show the main TUI surfaces of this
configuration.

## Gallery

| File               | Scenario     | What it shows                               |
| ------------------ | ------------ | ------------------------------------------- |
| `welcome.png`      | welcome      | The start screen with the header.           |
| `conversation.png` | conversation | A session with user and assistant messages. |
| `editor.png`       | editor       | The prompt editor with a typed prompt.      |
| `palette.png`      | palette      | The command palette (`/palette`).           |
| `reader.png`       | reader       | The transcript reader (`/vim`).             |
| `tools.png`        | tools        | Tool calls and their output.                |
| `ui-preview.png`   | ui-preview   | Shared TUI components (`/ui-preview`).      |

## Regenerate

```sh
pnpm run screenshots            # all scenarios
pnpm run screenshots palette    # one scenario
```

The script (`scripts/screenshots/capture.ts`):

- starts Pi in a headless terminal with a fixture session built by
  `scripts/screenshots/session.ts`;
- sends the input for the scenario. `palette`, `reader` and `ui-preview` send a
  slash command. `editor` types a prompt;
- checks that the expected text is on screen before it saves the image;
- rewrites repository paths to `/workspace` so no local path appears in the
  image.

The script uses Playwright. Its browser location is set by the script through
`PLAYWRIGHT_BROWSERS_PATH`.

### Settings

| Variable             | Default | Range  | Effect                     |
| -------------------- | ------- | ------ | -------------------------- |
| `PI_SCREENSHOT_COLS` | 120     | 40–240 | Terminal width in columns. |
| `PI_SCREENSHOT_ROWS` | 36      | 15–100 | Terminal height in rows.   |

The script also sets `PI_CODING_AGENT_DIR` for the Pi process it starts, so the
captures use this checkout's configuration.

## Fonts

The captures use Maple Mono (`@fontsource/maple-mono`) and a Nerd Font
symbols file, `scripts/screenshots/symbols-nerd-font-mono.ttf`. Its license is in
`scripts/screenshots/FONT-LICENSE.txt`.

## When to regenerate

Regenerate after changing a component in `apps/pi/lib/ui/`, the editor, the
header or the palette, so the gallery stays accurate.
