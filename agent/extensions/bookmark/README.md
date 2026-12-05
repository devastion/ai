# Bookmark

Use `/bookmark [label]` to label the latest assistant message on the active session branch for navigation in `/tree`. Whitespace around a supplied label is removed; an omitted or blank label defaults to `bookmark-` followed by the current Unix timestamp in milliseconds. Running the command again for the same message replaces its existing label. The command warns when the branch has no assistant message and reports errors from reading the branch or setting the label.

Use `/bookmarks` to select any labeled entry in the current session, including other branches. The list shows labels and short content previews. After selection, choose whether to summarize the branch being left, including an optional custom prompt; Pi's `branchSummary.skipPrompt` setting skips this choice. Cancelling a dialog does not navigate. Navigation uses Pi's session tree API, so Pi applies its usual target and branch behavior. An interactive UI is required; without one the command warns and does not navigate.

This extension does not provide an unbookmark command.
