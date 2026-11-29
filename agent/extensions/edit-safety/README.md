# edit-safety

Stops the agent from overwriting changes it has not seen (your editor, a formatter, another session, a subagent). Before `edit` or `write` on an existing file, it checks that the file still matches what the agent last read or wrote. If not, it blocks the call and tells the agent to re-read.

## Behaviour

- Tracks per session, for at most `maxTrackedFiles` files (least recently used evicted), the SHA-256 of files the agent read, edited or wrote. Files over `maxFileSizeMB` are not tracked.
- When a `bash` call starts, the tracker notes which tracked files still match their recorded state. When it ends (even with an error), those files that now differ are marked as changed by the agent's command. A file that already differed at the start stays an outside change.
- `/edit-safety off` turns off the checks only; tracking continues. Tracking pauses only during `ssh`, or when the config sets `enabled: false`.

| File state | `edit` | `write` |
|---|---|---|
| Not tracked | allow | block if `requireReadBeforeWrite` |
| Unchanged | allow | allow |
| Changed by the agent's own `bash` | allow | block |
| Changed by anything else | block | block |

- New files are never checked. Nothing runs while an `ssh` session is active.
- Each block appends an `edit-safety:block` entry `{ path, reason }`.

## Commands

- `/edit-safety` — tracked file count and the blocks this session.
- `/edit-safety on` / `off` — enable or disable for this session.

## Configuration

`edit-safety.json` in the agent directory:

```json
{ "enabled": true, "requireReadBeforeWrite": true, "maxTrackedFiles": 1000, "maxFileSizeMB": 5 }
```
