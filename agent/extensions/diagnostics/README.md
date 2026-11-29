# diagnostics

After a successful `edit` or `write`, the extension runs the project's type checkers and linters. It appends their errors to that tool result, so the model sees a broken edit at once.

## Behaviour

- Built-in checkers: `tsc` (whole project), `ruff` and `pyright` (edited files only; pyright is off by default).
- Custom checkers come from config. Parsers: `tsc`, `ruff-json`, `pyright-json`, `eslint-json`, `gnu`.
- Parallel edits in one root share one run (debounce `debounceMs`, one run per checker and root at a time).
- Block A lists errors in the edited file. Block B ("new-elsewhere") lists errors not in the baseline. The baseline is the first run of an agent run, so the first run reports no block B. Only `project`-scope checkers (`tsc`) produce block B.
- If a run takes longer than `maxWaitMs`, the result gets `status="pending"`. The blocks arrive later as a `steer` message.
- Edits made by a nested tool call (for example a codemode script) are also delivered as a `steer` message.
- Nothing runs while an ssh session is active, for `bash` changes, or for files outside the session cwd.
- The extension never downloads or installs a tool. It resolves binaries from `node_modules/.bin`, `<root>/.venv/bin` and PATH. In an untrusted project it skips binaries inside the project.

## Configuration

Global: `<agent dir>/diagnostics.json`. Project: `<cwd>/<CONFIG_DIR_NAME>/diagnostics.json`, read only for trusted projects. Keys: `enabled`, `severities`, `debounceMs`, `maxWaitMs`, `maxPerFile`, `maxElsewhere`, `checkers`, `custom`. A custom checker has `id`, `match`, `rootMarkers`, `bin`, `args` (`{files}`, `{root}`), `parser`, `scope` and `timeoutMs`.

## Commands

- `/diagnostics`: run the checkers now on the changed set. The result is shown as a notification, because `sendMessage` content always reaches the model.
- `/diagnostics on` and `/diagnostics off`: for this session only.
- `/diagnostics checkers`: list checkers, resolved binaries and roots.

## Known limits

- Breakage that the very first edit of an agent run causes elsewhere is not reported.
- A nearest `tsconfig.json` may not include the edited file. `tsc` then reports nothing for it. Solution-style tsconfigs (`files: []` with `references`) are skipped.
- Parser versions checked: TypeScript 7.0.2, ruff 0.17.4, pyright 1.1.414. The eslint parser follows the documented format only.
