# Spec: Mermaid renderer

## Problem

The agent needs a reproducible way to turn Mermaid source into a visual diagram and reusable vector and raster artifacts. Upstream renders through a shared browser and fetches Mermaid from a CDN. This project needs an offline and independently verifiable security boundary instead.

## Goals

- Provide a `render_mermaid` tool that produces SVG and PNG from Mermaid source.
- Make successful outputs available in interactive and headless sessions.
- Bound resource use and reject unsafe or unavailable renderer configurations.

## Non-goals

General browser automation, remote rendering, interactive editing, arbitrary shell commands, automatic desktop viewer launches and runtime package installation are excluded.

## Interface and proposed defaults

Extension: `agent/extensions/mermaid/`. Tool: `render_mermaid`. It accepts Mermaid source and an optional safe basename, not an arbitrary output path. It returns the SVG and PNG paths and an inline PNG when Pi supports it.

Write artifacts to an extension-owned session temporary directory. Use unique names and exclusive creation. Default limits are proposals: 256 KiB of source, 4 096 pixels per edge, 4 megapixels and 30 seconds per render. Preserve aspect ratio while scaling. Return a clear error when a valid diagram cannot fit within supported limits.

The upstream [Mermaid widget](https://github.com/Jitsusama/agentic-harness.pi/tree/51d72bfffb9e96958df71d8c37a16c1fa7cc4411/extensions/mermaid-widget) is a behavioral reference. Preserve applicable MIT notices if code is copied.

## Requirements

| ID | Requirement |
| --- | --- |
| MM-01 | When invoked, the tool MUST validate non-empty Mermaid source, the safe basename and the source-size limit. |
| MM-02 | When rendering, the extension MUST use a locally provisioned, version-pinned renderer without runtime CDN downloads. |
| MM-03 | When rendering succeeds, the tool MUST return a readable SVG and PNG from the same diagram. |
| MM-04 | When allocating outputs, the tool MUST use unique, exclusively created files in an extension-owned session temporary directory. |
| MM-05 | When rendering, the tool MUST enforce documented time, image dimension and pixel-count limits. |
| MM-06 | When parsing, rendering, promotion or cancellation fails, the tool MUST report failure and remove temporary or partially promoted output from that attempt. |
| MM-07 | When rendering untrusted source, the renderer MUST prevent arbitrary network access and access to credentials and unrelated files. |
| MM-08 | When a render succeeds, the extension MUST NOT launch an external viewer automatically. |
| MM-09 | When no TUI is available, the tool MUST return paths on success or a clear error on failure. |
| MM-10 | When a result names artifacts, the extension MUST document their lifetime and retain them until that lifetime expires. |
| MM-11 | When the renderer is unavailable in Pi-Bolt or Nix, the tool MUST return an actionable error without downloading or globally installing software. |
| MM-12 | When concurrent renders run, each call MUST use isolated names and temporary state. |

## Acceptance criteria

| ID | Requirements | Measurable check |
| --- | --- | --- |
| MM-A1 | MM-01, MM-03, MM-05 | Render a small flowchart. Assert both outputs are readable, represent the same source and the PNG stays within both pixel bounds. |
| MM-A2 | MM-01, MM-06 | Reject empty, oversized, malformed and unsafe-basename inputs. Assert no final outputs remain for each failed attempt. |
| MM-A3 | MM-04–06, MM-12 | Run concurrent renders and simulate timeout, abort, capture failure and second-file promotion failure. Assert no overwrites or partial final pairs. |
| MM-A4 | MM-02, MM-11 | Deny network access and render with the pinned local dependency. With the renderer missing, assert an explicit error and no download attempt. |
| MM-A5 | MM-07 | Use malicious diagrams to test blocked network requests, credential exposure and filesystem traversal against the actual runtime isolation boundary. |
| MM-A6 | MM-08–10 | Exercise TUI and headless calls. Assert no external viewer starts and named artifacts survive for the documented lifetime. |

## Edge cases

Test Unicode and large labels, invalid Mermaid syntax, diagrams with no valid dimensions, exact limits, duplicate basenames, shutdown during rendering and disk-full or permission failures. SVG is active content in some viewers. Keep it untrusted and document the risk when opening or embedding it.

## Security constraints

A headless browser alone is not a sandbox. Before implementation, demonstrate enforceable process and network isolation for the selected renderer on supported platforms. Strip secrets from its environment and restrict filesystem access using an enforced boundary, not a prompt or a blacklist alone. Reject the backend if these guarantees cannot be established. Validate artifact paths and prevent symlink-based escape and overwrite races.

## Open questions

- **Blocking design check:** Compare renderer alternatives for actual isolation, offline operation, maintenance, license and vulnerability exposure. The implementer documents the decision before adding a dependency.
- **VERIFY:** Determine how the chosen renderer and assets are packaged in Nix and work in the Pi-Bolt AOT build on supported macOS and NixOS systems.
- **VERIFY:** Determine whether Pi-Bolt can return an inline PNG and its supported image size. Returning paths remains required.
- Decide and test an artifact cleanup policy that does not invalidate paths while they are expected to remain usable.
