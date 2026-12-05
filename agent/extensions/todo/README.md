# Todo

Tracks session tasks through the `todo` tool and `/todos` command. Items have stable IDs, statuses, a source (agent, user or plan), and optional verification instructions. The full list includes verification instructions; the widget is compact.

`set` replaces the list, but refuses when any user or approved-plan item is unfinished, including blocked items. Use `add` or `update` to preserve those items. This protection is limited to bulk replacement: `remove` may remove any item individually. Done and cancelled items do not prevent `set`.

Use `/todos` to show the list, `add <title>` to add a user item, `done <id>` or `drop <id>` to finish one, `clear [done]` to clear items, and `widget on|off` to toggle the widget. Clearing unfinished items requires UI confirmation.

When an approved plan meets an unfinished list, choose **Append**, **Replace**, or **Cancel**. Cancel skips todo seeding; it does not revoke plan approval. Without a UI, the plan is appended. If no items are unfinished, the plan replaces the list without a prompt.

Every successful tool mutation records a `todo:state` custom entry synchronously; list calls and errors do not. Extension-produced tool results, including errors, expose a detached snapshot as `details: { state: { items, nextId, link? } }`. Host-generated errors may instead have empty `{}` details. This is a breaking change for consumers of the former raw `details` state; read `details.state` instead, and handle host errors separately. Restore continues to use the newest valid custom entry or successful legacy raw todo result on the active branch. New envelopes are not restore entries, so delayed results cannot supersede later commits. Older versions can restore the custom entries but do not understand the new result shape.

If append throws, the extension looks for the exact new entry in the original session's entries, or on its active branch if the session does not provide `getEntries`. Without `getEntries`, a listener that records, switches branches and then throws can leave the outcome ambiguous. When a commit lands on a branch that is no longer active, the active branch is restored without a mutation notification or plan-seeded confirmation. A post-commit publication failure is logged and does not undo the commit.
