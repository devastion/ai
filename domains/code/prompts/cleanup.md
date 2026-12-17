---
description: Identify removable code and resources with evidence for each deletion.
argument-hint: '[directory, package or feature]'
---

# Identify safe removals

Scope: $@

Use `change-impact` to locate owners, public exports, discovery, reflection,
fixtures, generated artifacts and upgrade paths. No text matches alone is not
proof. If authorized, give `historian` relevant commit evidence to explain old
compatibility paths. Rank safe removals separately from uncertain candidates,
with the smallest confirming check. Delete nothing.
