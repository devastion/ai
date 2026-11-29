# readonly

A session mode for planning. While it is on, the model can read and search but not change anything. It explores, then calls `submit_plan`; you choose Execute, Refine or Cancel.

> This is a guardrail against a model that drifts into changing things, not a sandbox. The bash check reads commands with a small tokenizer and an allowlist, and it fails closed on anything it cannot follow. It does not stop a program you allow from doing something unexpected, and it does not replace `guard`.

## Turning it on

| How | Effect |
| --- | --- |
| `/readonly on`, `/readonly off` | Turn the mode on or off. |
| `/readonly` | Toggle. |
| `/readonly status` | Show the mode and the last calls it blocked. |
| `/readonly show` | Show the latest submitted plan of this branch. |
| `ctrl+alt+p` (configurable) | Toggle. |
| `--plan` | On at startup (`session_start` with reason `startup` only). |
| `/<template>` | A prompt template listed in `autoOnTemplates` (default `plan`) turns it on when you submit it, with the notice `Plan mode on`. |

The footer shows `⏸ plan`. The mode, and the tools to bring back, are stored in a `readonly:state` entry (`{ active, savedTools }`) and rebuilt from the branch on `session_start` and `session_tree`, so a resumed session or another branch keeps its own state. A branch without an entry is off.

## What is allowed

The `tool_call` gate decides; the active tool list only steers the model.

- Tools: `read`, `grep`, `find`, `ls`, `bash`, `submit_plan`, `ask_user`, `web_search`, `fetch_content`, `get_search_content`, `source_check`, `web_enable`, `Agent`, `get_subagent_result`, `list_subagents`, plus `allowTools`, limited to registered tools. Everything else is blocked with `Plan mode is on: <tool> is disabled. …`.
- `bash`: read-only commands only (`ls`, `cat`, `rg`, `find` without `-exec`/`-delete`, `git status|log|diff|show|…`, version checks, `gh pr view|list|diff|checks`, …). Pipes, `&&`, `||` and `;` are fine when every part is allowed. Redirects into files are blocked; redirects to `/dev/null` and fd copies such as `2>&1` are fine. Substitutions, heredocs, background `&`, wrappers (`env`, `xargs`, `sudo`, `timeout`, …), `eval` and `source` are blocked, as is a `$` or glob in a command whose arguments are checked. The reason names the command (first 80 characters).
- `Agent`: only the types in `allowAgents`, and only with the keys `prompt`, `description`, `name`, `subagent_type`, `model`, `thinking`, `max_turns`, `run_in_background`, `inherit_context` and `isolated`. A call with `resume`, `isolation`, `schedule` or any other key is blocked. The default types are `scout`, `planner`, `plan-critic`, `architect` and `researcher`. `reviewer`, `security-reviewer` and `debugger` are not on the list because their definitions grant `bash`, which can change files. The gate does not run inside a subagent's session: an agent's `tools:` list limits built-in tools only, so `scout`, `planner`, `plan-critic` and `architect` keep whatever extension tools their session loads. Only `researcher` limits them (`ext:` selectors). Known gap: pi-tasks tools such as `TaskCreate` and `TaskExecute` are extension tools too, so a subagent session may load them; `TaskExecute` spawns agents over the `subagents:rpc:spawn` bus, which this gate does not see. Not verified against the installed subagents fork. Add `allowAgents` entries only for agents you trust.
- `codemode`, `tool_search`, `SubagentWorkflow`, `steer_subagent` and `TaskExecute` (pi-tasks) can reach other tools, so `allowTools` rejects them with a warning.

While the mode is on, a `<readonly>` block is added to the system prompt.

## `submit_plan`

Parameters: `goal`, `steps` (1–30 of `{ title, files?, verify? }`), and optional `risks`, `acceptance`, `questions`. The tool is inactive until the mode is on, and an error (`Plan mode is off; just do the work.`) when it is off. The plan renders as Markdown, then a dialog titled `Plan: <goal>` offers:

- **Execute**: the mode turns off, the saved tools come back, and the model gets the approved plan to carry out. The options start with Execute, or with Refine when the plan has open questions (the dialog has no default).
- **Refine**: asks `What should change?`, stays on and tells the model to change the plan and call `submit_plan` again. Escaping the question counts as Cancel.
- **Cancel** or Escape: stays on; the model is told to stop and wait.

Without a UI the plan is recorded and the mode stays on. Every submission appends a `readonly:plan` entry (`{ goal, steps, decision, feedback? }`; `decision` is `execute`, `refine`, `cancel` or `none`) and a `readonly`/`decision` metric (`decision`, `steps`).

## Config

`<agent dir>/readonly.json`. A missing file gives the defaults. An invalid file gives all defaults and one warning on the first `session_start`.

```json
{
  "shortcut": "ctrl+alt+p",
  "autoOnTemplates": ["plan"],
  "allowTools": [],
  "allowAgents": ["scout", "planner", "plan-critic", "architect", "researcher"],
  "bash": { "allow": { "add": [["make", "-n"]] } },
  "savePlans": false,
  "plansDir": ".pi/plans"
}
```

- `allowTools` adds to the tool list; `allowAgents` replaces the default list.
- `bash.allow.add` lists extra prefixes as word arrays. A command that starts with one is allowed; it still may not contain `$`, globs, redirects or substitutions.
- With `savePlans`, Execute writes `<cwd>/<plansDir>/<YYYY-MM-DD-HHmm>-<slug>.md`, creating the directory and never overwriting (`-2`, `-3`, …). A write failure is reported in the result; the plan is still approved.

## Events

`readonly/status/v1` with `{ active }` on every change; publish `readonly/status/request/v1` to get it again (`READONLY_STATUS_EVENT` and `READONLY_STATUS_REQUEST_EVENT` in `@devastion/pi-lib`).
