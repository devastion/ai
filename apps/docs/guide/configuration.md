# Configuration

`%agent%` reads two kinds of configuration:

- **Settings**: Pi's own `settings.json` (model, provider, tools and so on).
- **Options**: each extension's values in `extensions.json`, under the extension's name. Every extension page lists its
  options and their defaults.

## Layers

Both are merged from layers, lowest first. Options merge key by key and arrays replace, unless an extension's page
says otherwise.

| Layer   | File                                                  | Notes                                                              |
| ------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| default | the extension's built-in defaults                     | options only                                                       |
| bundled | shipped beside the binary                             | the defaults `%agent%` is built with                               |
| user    | `extensions.json` / `settings.json` in the config dir | see [Where it keeps files](./getting-started#where-it-keeps-files) |
| project | `%configDir%/extensions.json` in the project          | read only in a trusted project                                     |

A project's files are read only after you trust the project. Some safety-related options are **tighten-only**: a project
file can make them stricter but never loosen or replace them. The [safety gate](../extensions/safety-gate),
[tools](../extensions/tools), [redact](../extensions/redact) and [telemetry](../extensions/telemetry) pages say
which.

## Keybindings

`%agent%` ships Pi keybindings that suit Vim users: `Ctrl+K` and `Ctrl+J` move up and down in lists, pickers and
autocomplete, besides the arrow keys. While autocomplete shows, they move the selection instead of inserting a newline
(`Ctrl+J`) or deleting to the end of the line (`Ctrl+K`); in the prompt otherwise they keep those jobs.
`keybindings.json` in your config dir overrides them action by action, as it does Pi's defaults; `/hotkeys` lists
the keys in use.

## Skills and prompt templates

`%agent%` ships skills (listed as `/skill:<name>` in command completion) and prompt templates (`/<name>`). A skill or
prompt template of the same name in your config dir, or in a trusted project, replaces the shipped one; Pi reports the
collision at startup.

## Editing `extensions.json`

```json
{
  "$schema": "./extensions.schema.json",
  "safety-gate": {
    "actions": { "git-push-force": "block" }
  }
}
```

On session start `%agent%` copies `extensions.schema.json` into the config directory, so editors can complete and check
the file. A missing file or key is normal. An invalid value or a JSON syntax error gives one warning, and that layer's
last valid value stays in use. Changes are picked up live in interactive and RPC mode.
