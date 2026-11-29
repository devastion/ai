# structured-output

Makes a run end with output that matches a JSON Schema. The model returns it through the `structured_output` tool, which ends the run (`terminate: true`). Useful for scripted runs (`pi -p --schema … --structured-out …`) and for reports with a fixed shape.

## Selecting a schema

| How | Effect |
| --- | --- |
| `--schema <name\|path.json>` | Selects a schema at startup (`session_start` with reason `startup` only). A value that ends with `.json` or contains `/` is a file path, relative to the working directory; anything else is a name. |
| `/schema` | Shows the selected schema, the available ones with their source (`built-in`, `global`, `project`) and the skipped files. |
| `/schema <name\|path.json>` | Selects a schema. |
| `/schema off` | Turns structured output off. |
| `/schema show [name]` | Prints a schema (the selected one by default). |

While no schema is selected, the tool is not active. Between user runs with a schema selected it stays active and answers "No structured result is needed for this run." without ending the run; a `/schema` change during a run (including `off`) leaves the tool as the run had it and takes effect when the run settles. Each change appends a `structured-output:schema` entry (`{ name }`, `{ name: null }` for off). The selection is rebuilt from the branch on `session_start` and `session_tree`, so a resumed session or another branch keeps its own choice. `--schema` overrides the branch only on startup. A schema chosen by file path is stored as `{ name, path }` (absolute path) and re-read from that path on `session_start` and `session_tree`, so `/reload` keeps the file schema even when a built-in or global schema has the same name; if the file is gone, output is turned off with a warning (once per missing schema until another schema is selected). Entries without `path` are looked up by name. `--schema` is applied before the branch and appends no entry when the branch already holds the same selection. The names `off` and `show` are subcommands of `/schema`, so a schema with that name cannot be selected by name.

## Schemas

- Global: `<agent dir>/schemas/*.json`. Project: `<cwd>/.pi/schemas/*.json`, read only when the project is trusted. A project schema replaces a global one of the same name; a file named `summary.json` replaces the built-in.
- The name is the file name without `.json`.
- The root must be `type: "object"`. An optional top-level `description` is appended to the tool description.
- Built-in `summary`: `headline` (string), `summary` (string), `actionItems` (string array), all required.
- A file is skipped, with one warning that names every skipped file, when it is larger than 64 KB, is not valid JSON, has a root that is not an object schema, has `properties` that is not an object, uses an external `$ref` (anything not starting with `#`), or fails to compile.

## Tool

`structured_output` takes the schema as its parameters. A valid call returns the result as 2-space JSON, with `details` `{ schema, value }`, and ends the run. The first valid result of a run wins; a later call gets a "result already recorded" text and changes nothing. Pi validates the arguments before the tool runs; the check inside the tool is a second line of defence and returns an error without `terminate`.

The result renders as the schema name, then `key: value` lines for the top-level fields (strings cut to 120 characters, arrays as numbered lists, nested objects as `{…}`). Expanded, it shows the full JSON.

## Missing or rejected calls

- If the run is about to settle without a result, the extension adds one reminder per user prompt (`agent_before_settle`, only when the outcome is `completed`; a custom-message run before the first user prompt is ignored) and lets the model continue. If there is still no result, the run fails.
- After three rejected calls (`tool_execution_end` with an error) the tool is removed from the active set for the rest of that prompt and the run fails with no reminder.
- Aborting (Esc) fails the run with the error `aborted` and no notice.

## Output

With `--structured-out <path>`, when the run settles the extension writes (creating parent directories, overwriting) one of:

```json
{ "ok": true, "schema": "summary", "value": {} }
{ "ok": false, "schema": "summary", "error": "structured_output was not called" }
```

It also publishes `structured-output/result/v1` on `pi.events` with `{ ok, schema, value?, error? }` (`STRUCTURED_OUTPUT_RESULT_EVENT` and `parseStructuredOutputResult` in `@devastion/pi-lib`) and a metric `structured-output`/`result` with `schema`, `ok` and `attempts`. A failure shows the notice `structured_output was not called` (or the rejection count). Without a UI, where `notify` does nothing, every notice (failure, unresolved `--schema`, skipped schema files, a failed output write) is also written to stderr. When `--schema` cannot be resolved and `--structured-out` is set, the file is written at startup with `{ "ok": false, "schema": "<the --schema value>", "error": … }`. If `--structured-out` is not set, a failed `--schema` only turns output off at startup, and the first `/tree` (`session_tree`) restores the branch's schema. With `--structured-out`, the failure stays in the file and branch changes cannot turn output on; an explicit `/schema <name>` or `/schema off` replaces the failed state. Nothing happens for a run that had no schema selected.
