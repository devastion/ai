# Spec: Content viewer

## Problem

The user cannot conveniently inspect a long file in Pi without leaving the session. A read-only overlay provides scrolling and themed rendering without changing the file.

## Goals

- Open an explicitly named local text file in a scrollable Pi TUI overlay.
- Render Markdown, diffs and source text with the active theme.
- Keep the session responsive and handle unsupported files explicitly.

## Non-goals

Editing, remote browsing, images, watching files, a file picker and new syntax-highlighting dependencies are outside this scope.

## Interface and design

- Extension: `agent/extensions/content-viewer/`. Command: `/view <path>`.
- Resolve relative paths against the session working directory. Preserve spaces in paths. With no argument, show usage.
- Use Pi's `ctx.ui.custom()` and existing TUI components where suitable. Use the active Pi theme, including `tokyonight-night` when selected.
- Recognize `.md` as Markdown and `.diff` and `.patch` as diffs. Treat other text as plain source, with line numbers when practical. Syntax coloring is optional.
- Show the file name, current position, scrolling controls and whether the view wraps or truncates long lines. Support `j`/`k`, arrow keys, page movement, beginning/end and Escape.
- Proposed default maximum file size: 2 MiB. Reject a file above the limit instead of presenting a partial view as complete.

The upstream [content viewer](https://github.com/Jitsusama/agentic-harness.pi/tree/51d72bfffb9e96958df71d8c37a16c1fa7cc4411/extensions/content-viewer-widget) is a behavioral reference, not a required dependency. Preserve applicable MIT notices if code is copied.

## Requirements

| ID | Requirement |
| --- | --- |
| CV-01 | When the user invokes `/view` with a path, the extension MUST resolve and open the named file read-only. |
| CV-02 | When the user invokes `/view` without a path, the extension MUST show usage without opening an overlay. |
| CV-03 | When the file is Markdown, a diff or other text, the viewer MUST choose the display mode described above. |
| CV-04 | While the overlay is open, the viewer MUST provide the navigation controls described above. |
| CV-05 | When file content contains terminal control sequences, the viewer MUST render them safely without executing them. |
| CV-06 | When a file exceeds the size limit, the viewer MUST reject it and state the limit. |
| CV-07 | When the path is missing, unreadable, a directory or binary, the viewer MUST report an actionable error. |
| CV-08 | When the session is not interactive TUI, the command MUST report that the viewer requires a TUI. |
| CV-09 | When the overlay closes or the session ends, the viewer MUST release its UI state and return control to Pi. |
| CV-10 | When the terminal resizes or the theme changes, the viewer MUST redraw within the available width. |
| CV-11 | When the viewer resolves and opens a path, it MUST respect applicable file-access policy without introducing a broader access path. |
| CV-12 | When a file changes while displayed, the viewer MUST describe its content as a snapshot rather than implying live updates. |

## Acceptance criteria

| ID | Requirements | Measurable check |
| --- | --- | --- |
| CV-A1 | CV-01–03 | Open fixtures for Markdown, patch, source, unknown extension and a path with spaces. Assert the selected mode and unchanged file contents. |
| CV-A2 | CV-04, CV-09 | Exercise each navigation key on empty, single-line and multi-page files. Escape closes the overlay and restores the editor. |
| CV-A3 | CV-05, CV-10 | Render ANSI, OSC, wide characters and combining marks at narrow and resized widths. Assert file-origin control sequences are not passed through and no rendered line exceeds the width. |
| CV-A4 | CV-06–08 | Test missing, unreadable, directory, binary and over-limit paths and non-TUI mode. Each returns a clear error without a stuck overlay. |
| CV-A5 | CV-11 | Test path normalization, symlinks and the actual guard boundary. A denied path is not opened. |
| CV-A6 | CV-12 | Change a fixture after opening. The overlay remains explicitly identified as a snapshot. |

## Edge cases

Empty files, files at the exact size limit, malformed UTF-8, long lines, CRLF, terminal resize during display, concurrent session switches and file removal after opening need explicit tests. The implementation must not infer that an extension is safe merely from its suffix.

## Security constraints

File contents are untrusted terminal input. Sanitize controls before themed rendering. Do not send contents to a model, log them or open a shell. Resolve symlinks according to the enforced file-access policy. A user-named path is not permission to bypass a policy.

## Open questions

- **VERIFY:** Determine how slash commands participate in the existing `guard` file policy. If commands bypass it, define an independently enforceable boundary before implementation.
- **VERIFY:** Confirm Pi-Bolt's overlay lifecycle and scroll component behavior across `/new`, `/resume` and `/reload` in a live TUI.
- Decide whether a user-configurable size limit is needed after the default is tested.
