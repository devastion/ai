# debug-provider

Opt-in capture of the raw provider stream events of each assistant message, and optionally of the request payload, into local files. A capture is summarised in one session entry that holds no content. Nothing leaves the machine. Capture is off until you switch it on.

> **Captures are not redacted.** `redact` only covers tool results, so event and request files can contain secrets (keys, file content, prompts). A later extension may still change the payload after it was captured. Files are mode `0600` in directories of mode `0700`. Do not share them unreviewed.

## Use

| Command | Effect |
| --- | --- |
| `/debug-provider` | Toggle capture |
| `/debug-provider on [--request]` | Capture on; `--request` also keeps the request payload |
| `/debug-provider off` | Capture off; the open buffer is discarded and nothing is written for it |
| `/debug-provider status` | On or off, request capture, captures this session, directory size |
| `/debug-provider last` | Last summary plus a prompt-cache diagnosis |
| `/debug-provider path` | Capture directory of this session |

`pi --debug-provider` switches capture on from the first request. It wins over a saved `off` for that process and is not saved. `/debug-provider off` ends it. The state set by the commands is saved in the session (`debug-provider:state`) and restored on `session_start` and `session_tree`. The footer shows `⚙ capture` while capture is on.

## Files

`<agent dir>/debug-provider/<session id>/`:

- `<n>-<provider>-<model>.jsonl`: a header line `{provider, api, model, startedAt}`, one line `{ms, data}` per event (`ms` since the request start), a footer `{summary}`.
- `<n>-request.json`: the request payload, only with request capture.

Each file is written once, at the end of the assistant message. Past `maxEventsPerMessage` or `maxBytesPerMessage` events are no longer stored, but the count stays exact and the summary says `truncated`. A failed write keeps the summary with `file: null` and warns once per session.

## Summary entry

`debug-provider:capture` holds `n`, `provider`, `api`, `model`, `events`, `truncated`, `ttftMs`, `durationMs`, `outputTokensPerSec`, `usage`, `cacheHitRate`, `stopReason`, `toolCalls` (names only), `error`, `file`, `requestFile`. Message text, event data and request content are never in it. Collapsed, the entry is one line (`⚙ provider/model · events · TTFT · duration · cache %`); expanded, it shows every field and the first 50 events read from the file. TTFT is the time of the first content or tool-call delta (the first event when none is recognised).

## Cache diagnosis

`/debug-provider last` reports `Cache miss: the prompt prefix changed.` when the previous capture read from the cache, the last read nothing and the prompt grew. When both captures kept the request, it also names the first differing part: system prompt, tool list or message index. Best effort.

## Retention

On `session_start`, session directories under `<agent dir>/debug-provider/` older than `retentionDays` are deleted. Symlinks, other files and the current session are left alone.

## Configuration

`<agent dir>/debug-provider.json` (global only):

```json
{ "captureRequest": false, "retentionDays": 3, "maxEventsPerMessage": 20000, "maxBytesPerMessage": 20971520 }
```

`captureRequest: true` makes request capture the default when capture is switched on.
