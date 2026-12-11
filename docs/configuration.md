# Configuring extensions: `extensions.json`

The extensions compiled into an agent read their options from `extensions.json`. Each top-level key is an extension's
name; its value holds that extension's options. Any option you leave out keeps its value from the layer below.

```json
{
  "$schema": "./extensions.schema.json",
  "hello-world": { "greeting": "Ahoy" }
}
```

The examples below use the agent `agent`, whose config directory is `.agent`. Other agents use their own names.

## Where the files are

From lowest to highest precedence. Each extension's object is deep-merged; a list replaces the one below it.

| Layer   | File                                                                                                                                                                                                                            | Notes                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| default | built into each extension                                                                                                                                                                                                       | every option has one                  |
| bundled | `defaults/extensions.json` next to the agent's executable                                                                                                                                                                       | the agent's own defaults; do not edit |
| user    | your config directory: `$XDG_CONFIG_HOME/agent/extensions.json` if `XDG_CONFIG_HOME` is set (an absolute path), else `~/.agent/extensions.json`; with `AGENT_CODING_AGENT_DIR` (or `--agent-dir`), `<that dir>/extensions.json` | yours                                 |
| project | `.agent/extensions.json` in the directory you start the agent in                                                                                                                                                                | only in a **trusted** project         |

The agent never creates or edits `extensions.json`; create it yourself.

## Project files and trust

A project's `.agent/extensions.json` is read only when the project is trusted, like the project's `settings.json`. Having
the file makes the agent ask whether to trust the project (if it has not saved a decision for it). `--approve` trusts the
project for one run, and `--no-approve` ignores its files for one run. Without a decision and without a terminal to ask
in (print mode), the project's file is ignored.

## Editor validation and completion

Each agent ships `extensions.schema.json`, the JSON Schema of the extensions it contains, with each option's description
and default. At startup the agent copies it into your config directory, beside your `extensions.json`, so
`"$schema": "./extensions.schema.json"` works there. In a project file, point `$schema` at that copy with an absolute
path, or leave it out.

Keys of extensions the agent does not ship are allowed (so one file can serve several agents); the agent warns about them.

## Live reload

While the agent runs interactively (or over RPC), it notices changes to your file and to the trusted project's file
within about a second, including a file created after the agent started, and one an editor replaces when it saves.
Extensions pick up the new values without a restart. In print mode (`-p`) the files are read once.

## Mistakes

- A value an extension does not accept (for example `"greeting": 1`) gives a warning naming the file and the option
  (`hello-world.greeting: must be string`). That file's previous valid value for the extension stays in use (at startup:
  the layer below).
- Invalid JSON gives a warning with the file, line and column; the file is ignored until it is valid again (while the
  agent runs, its last valid content stays in use).
- An unknown top-level key gives a warning only.

Check what an extension resolved, and where each value came from: `/hello config` shows `hello-world`'s options, the layer
of each (`default`, `bundled`, `user`, `project`), and the files read.

## Example

`~/.agent/extensions.json`:

```json
{
  "$schema": "./extensions.schema.json",
  "hello-world": { "greeting": "Ahoy" }
}
```

`~/code/demo/.agent/extensions.json` (a trusted project):

```json
{
  "hello-world": { "showPaths": false }
}
```

Started in `~/code/demo`, `/hello` replies `Ahoy from agent`, `/hello paths` says the paths are hidden, and `/hello config`
shows `greeting: "Ahoy" (user)` and `showPaths: false (project)`.

## Pi settings

`settings.json` works as in Pi (`vendor/pi/packages/coding-agent/docs/settings.md`), with one more layer: each agent
can ship defaults in `defaults/settings.json` next to its executable, below your `settings.json` and the project's.
