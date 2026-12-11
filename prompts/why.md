---
description: Explain from Git history why code looks the way it does
argument-hint: '<file:line | file | symbol>'
---

Explain why ${@:-the code in the current context} looks the way it does, from its history. Change no files.

Find where it lives, then trace it back: `git log -L <start>,<end>:<file>` or `git log -L :<function>:<file>` for a
range or function, `git blame -w -C` for single lines, `git log --follow` across renames, and `git log -S<text>` for when
a line first appeared. Read the commits that shaped it, their messages and diffs, and the pull requests or issues they
reference (`gh pr list --search <sha> --state merged` when `gh` is available).

Answer first in one paragraph: why it is this way and what problem it solved. Then the timeline of the commits that
matter (short hash, date, author, one line each), and any constraint it still protects that a change would break. Say
plainly when the history does not explain it.
