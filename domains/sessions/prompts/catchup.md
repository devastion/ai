---
description: Catch the user up on what changed since their last message and list every decision waiting on them.
argument-hint: '[focus]'
---

# Catch up

Focus: $@

Cover what changed in this session since the last message the user wrote
before this command. Tool results, subagent reports and notifications are not
their messages. Assume they remember that message and nothing after it. Keep
this turn read-only: check the current state of files, branches, CI runs and
background jobs this session touched, but do not change, start or post
anything.

Write like one person catching up another. Say what changed for the user, not
how you did it. Leave out hashes, paths, commands and counts unless the user
needs one to act. Check each number against its source.

1. Open with one sentence that names what waits on the user, or says nothing
   does. If nothing happened and nothing waits, say so and stop.
2. Summarize what happened in under 100 words: one line per thing the user
   asked for, with its outcome and whether it is done, running, failed or
   unchecked. Name bugs found on the way. Never mark something done that
   still waits on the user. Add one line for work left that you can do.
3. List every action item: a call only the user can make, such as a product
   choice, an approval, an irreversible step or access you lack, including
   open items raised earlier. Do not invent items or list work you can do
   yourself. For each, give the call, your pick, what it changes for users,
   the evidence behind the pick and its risk even when low, in about 30
   words. Group items that share a call under it, riskiest first. For a
   choice between options, give each option's gain and cost. Write "unknown"
   for a missing fact. Never shorten the list to save words; the reply alone
   must be enough to decide.

Add a picture only when it explains a connection better than text: an
existing screenshot, or a Mermaid diagram of at most six boxes. Never draw a
status list or a number nobody measured.
