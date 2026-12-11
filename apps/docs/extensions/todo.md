# @devastion/todo

A todo list for multi-step work: a model-callable `todo` tool and a live widget. Compiled into the agents that list
`todo` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the list as pure data: `src/state.ts`.
- Options: `src/config.ts`, key `todo` in `extensions.json`:
  - `enabled` (default `true`; when `false` the tool, the widget and the `plan:approved` listener are off, takes effect
    on `/reload`).
  - `display` (default `overlay`): `overlay` (below) or `widget`, takes effect on `/reload`.

## The tool

`todo` takes an `action`: `add` (`text`), `update` (`id`, `text` and/or `done`), `complete` (`id`), `remove` (`id`) or
`list`. Every result is the full list, counts first:

```
todo: 1 open, 1 done (2 total)
Added #2.
[x] #1: Read the config
[ ] #2: Write the test
```

A bad call (missing text or id, unknown id) returns the same list with an `Error: …` line.

## State

Nothing is written to user directories. The list is rebuilt from the current session branch: the details of the `todo`
tool results and `todo-state` entries, last one wins. So it survives `/reload` and resume, and a branch or fork carries the
list as it was at that point. `/tree` navigation rebuilds it.

## Widget

Done (`☑`) and open (`☐`) items above the editor, updated after every `todo` call and plan approval. Print and JSON mode
(`ctx.hasUI` false) render nothing.

## Overlay

In the terminal UI, with `display: "overlay"` (the default), the same items show in a side panel on the right of the terminal UI instead (the UI kit's
`openSidePanel`, which does not take keyboard focus), up to 60% of the terminal's height.

| Key            | Action                                       |
| -------------- | -------------------------------------------- |
| `alt+t`        | switch between the side panel and the widget |
| `ctrl+shift+k` | scroll the panel up                          |
| `ctrl+shift+j` | scroll the panel down                        |

Below 100 columns the panel hides and the widget shows. RPC mode keeps the widget.

## Event `plan:approved`

A public contract with `@devastion/plan-mode`, which emits it on `pi.events` when the user approves a plan, with the payload
`{ steps: string[] }`. This extension replaces the open items with those steps (done items stay, the steps get new ids) and
saves the list in a `todo-state` entry. Neither package imports the other; without this extension the steps only show in
the chat.

<!--@include: ../.vitepress/options/todo.md-->
