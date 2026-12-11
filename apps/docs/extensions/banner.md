# @devastion/banner

Replaces Pi's startup header with the **Banner**: the agent's name in block letters above details about the host and
session. Compiled into the agents that list `banner` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the block letters: `src/letters.ts`; the layout: `src/layout.ts`; the detail rows:
  `src/rows.ts`; OS, editor and git lookups: `src/host.ts`.
- Options: `src/config.ts`, key `banner` in `extensions.json`.

## Behaviour

- It runs in the interactive terminal UI only (`ctx.mode === "tui"`), and not when the `quietStartup` setting is `true`
  (`"header"` keeps it). With `enabled` off, Pi's own header stays.
- The title is the `title` option, or the agent's name when it is empty. Letters `a`–`z`, digits and `-` are drawn as
  four-row blocks, coloured with the theme's `accent` (top half) and `borderAccent` (bottom half). A title with any
  other character, or a terminal narrower than the blocks, shows the title as bold plain text.
- Below the title, centred:
  - host row: OS and version (`sw_vers` on macOS, `PRETTY_NAME` from `os-release` on Linux) with the CPU architecture,
    the external editor (the `externalEditor` setting, else `$VISUAL`, `$EDITOR`), and the Pi version;
  - session row: the working directory's name and its git branch (`project`), and the current provider/model with its
    thinking level (`model`; the level only for reasoning models). The model row redraws on `model_select` and
    `thinking_level_select`.
- A row wider than the terminal shows one field per line. Changes to `title`, `nerdFont`, `project` and `model` in
  `extensions.json` redraw the banner at once; `enabled` takes effect on `/reload`.
- `nerdFont` off removes the icons, for fonts without Nerd Font glyphs.

<!--@include: ../.vitepress/options/banner.md-->
