# output-filter

Removes noise from `bash` and `powershell` results before the model sees them: colour codes, progress bars, repeated lines and package-manager chatter. Errors are never dropped. The full output stays in a file.

It hooks `tool_result` and patches only `content`. `details`, `isError` and the exit code are untouched.

## Behaviour

Steps, in order: ANSI codes, carriage-return progress lines (keep the last state), noise lines, runs of 10 or more passing-test lines, consecutive identical lines (`line (×N)`), runs of 3 or more blank lines.

- **Protected lines:** a line matching `keep` (`error`, `Error`, `ERR!`, `FAIL`, `failed`, `✗`, `×`, `Traceback`, `Exception`, `panic`, `warning:`, `WARN` not followed by `deprecated`, `path:line:col`) is never removed by the noise or passing-line steps. It can still collapse into `line (×N)` when it repeats.
- **Pass-through:** no filtering when the command's first word (after `cd … &&`, `env X=Y`, `time`) is `cat`, `head`, `tail`, `less`, `sed`, `awk`, `jq`, `yq`, `diff`, or `git` with `show`, `diff`, `log -p`, `cat-file`, `blame`.
- **Minimum gain:** the filtered text is used only when it removes at least `minLinesSaved` lines or `minRatioSaved` of the characters.
- **Full output:** the original is written to `<tmpdir>/pi-output-filter/<sessionId>/<toolCallId>.log` and the result ends with `[output-filter: removed <n> lines (<steps>). Full output: <path>]`. If the file cannot be written the output is left unfiltered. At `session_start` the extension deletes its own `.log` files older than 7 days.

## Commands

| Command | Behaviour |
| --- | --- |
| `/output-filter` | State, lines and characters removed this session, top 5 noise patterns by hits |
| `/output-filter off` / `on` | Disable or enable for this session |

## Configuration

`<agent dir>/output-filter.json` (global only). Invalid regexes are dropped with one warning.

```json
{
  "enabled": true,
  "noise": { "add": [], "replaceDefaults": false },
  "keep": { "add": [] },
  "passthrough": { "add": [] },
  "minLinesSaved": 20,
  "minRatioSaved": 0.1
}
```

`passthrough.add` lists command names (first words). `noise.add` and `keep.add` are regex sources.

## Layout

`src/clean.ts`, `src/patterns.ts` and `src/command.ts` are pure (no pi imports, no I/O). `src/filter.ts` applies the gain rule, `src/files.ts` writes and prunes logs, `src/config.ts` loads the config.
