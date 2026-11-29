# header

Replaces pi's startup header with a gradient logo and one info line: the pi version and the local
environment (OS, editor, Pi-Bolt version). TUI only: in other modes the extension does nothing.

## Info line

| Part    | Source                                                                          |
| ------- | ------------------------------------------------------------------------------- |
| Version | `VERSION` from `@earendil-works/pi-coding-agent`; `agent` alone when unknown.   |
| OS      | macOS version, or the name in `/etc/os-release` on Linux (NixOS gets its icon). |
| Editor  | From the environment (`src/detect/editor.ts`).                                  |
| Pi-Bolt | `pi-bolt --version`. Hidden when the binary is missing or the output is odd.    |

Detection never throws. A part that cannot be detected is left out. Icons are Nerd Font glyphs
(`src/editors.ts`), so the terminal font must provide them.

## Over SSH

The `ssh` extension publishes `ssh/status/v1` and answers `ssh/status/request/v1`. When it reports
a remote, the local environment line is hidden, because it would describe the wrong machine. With no
answer, detection starts at once and a later status event only hides or shows the line.

## Lifecycle

`session_start` installs the header and starts detection. `session_shutdown` removes it. Results
from an earlier start are dropped, so a quick restart cannot show stale data.

## Files

| File                | Role                                                    |
| ------------------- | ------------------------------------------------------- |
| `src/index.ts`      | Wires pi events to the controller.                      |
| `src/controller.ts` | Lifecycle, detection and SSH state.                     |
| `src/store.ts`      | Header state and updates.                               |
| `src/header.ts`     | Component and rendering.                                |
| `src/layout.ts`     | Logo and info line layout, width handling.              |
| `src/detect/`       | OS, editor and Pi-Bolt detection.                       |

No config file and no commands. Run the tests with `pnpm exec vitest run agent/extensions/header`.
