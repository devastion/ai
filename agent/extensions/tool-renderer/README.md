# tool-renderer

A pi extension that draws the built-in `read`, `bash`, `edit`, `write`, `grep`, `find` and `ls`
calls as one-line summaries. It changes only how rows look; the model sees the same results.
It registers no tool: it uses `pi.registerToolRenderer`, so tool schemas, prompt text and
`execute` stay untouched.

```
/tool-render            show the mode
/tool-render compact    one line per call (default)
/tool-render full       pi's own renderers, unchanged
```

## Compact rows

| Tool | Call line | Result line |
| --- | --- | --- |
| `read` | `read <path> [:offset+limit]` | `200 lines`, `image`, `N lines (truncated)` |
| `bash` | `$ <command, 100 chars> [timeout Ns]` | `exit 0`, `exit 1` (error colour), `error` when no code can be read |
| `edit` | `edit <path> · <n> edits` | `+3 −1` from `details.diff` |
| `write` | `write <path> · <n> lines` | `wrote N lines` |
| `grep` | `grep <pattern> [in <path>] [glob]` | `12 matches in 4 files` |
| `find` | `find <pattern> [in <path>]` | `N paths` |
| `ls` | `ls <path>` | `N entries` |

A failed result other than `bash` shows its first line in the error colour. While a result is
partial the row says `reading…`, `running…`, `editing…`, `writing…`, `searching…` or `listing…`.
The result line ends with the tool's duration when pi reports one.

Blocks other extensions append to a result become tags on the result line and are hidden from the
collapsed row: `⚠ N diagnostics` (diagnostics), `rules: sql` (scoped-rules), `filtered −N`
(output-filter), `N redacted` (redact). Expanding a row (pi's tool-expand key) shows the first
`expandedLines` lines of output (edit: the coloured diff) followed by the full marker blocks.

## Config

`~/.pi/agent/tool-renderer.json`; a bad value gives a warning and the default.

```json
{
  "defaultMode": "compact",
  "expandedLines": { "read": 15, "bash": 20, "edit": 30, "write": 15, "grep": 20, "find": 20, "ls": 30 }
}
```

The mode is saved as a `tool-render:mode` session entry and restored on `session_start` and
`session_tree`; without an entry `defaultMode` applies.

## Compatibility

- **Other extensions' renderers:** a tool is wrapped only when the renderers `next()` returns are
  pi's built-in ones (same function or same source text as `createAllToolRenderers()` from pi's
  `core/tools/renderers`). Another extension's own `renderCall`/`renderResult` pass through
  unchanged. pi does not export that module, so it is loaded by file URL at `session_start`. If
  that fails, a warning is shown and no tool is wrapped.
- **ssh:** the `ssh` extension re-registers `read`, `write`, `edit`, `bash`, `ls` and `find` by
  spreading the built-in definitions, which carry no renderers. Their rows use the built-in
  renderers, so they are wrapped like local tools. `grep` is removed while connected.
- **`edit`:** its shell is `self`, so compact rows apply the `outputPad` padding themselves.
- **Failure:** if a compact renderer throws, the original renderer draws the row and one warning
  is shown per session. An error in the original propagates.
- **HTML export** (`/export`) follows the active mode: it uses the renderers that are active when
  the export runs.
- **Redraw:** pi has no redraw call for extensions. `/tool-render` flips the tool-expansion
  state twice to re-render rows. Rows created before a mode change are re-rendered by that; if a
  pi version stops doing so, the new mode applies the next time a row renders.
- **Not done:** no third mode, no colouring by guard risk.
