---
description: Recover the evidence behind an implementation decision from Git history.
argument-hint: '<symbol, path, behavior or revision>'
subagents: [historian]
inherit_context: false
---

# Reconstruct a decision

Question: $@

Load `git-archaeology`. Use local read-only history, following renames and
comparing parent diffs. Return a short timeline and separate
observed behavior, documented rationale and inference. Do not fetch, switch
revisions, run old code or modify the checkout.
