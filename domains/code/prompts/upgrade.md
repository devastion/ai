---
description: Assess an upgrade against the resolved dependency and real consumers.
argument-hint: '<package and proposed version>'
---

# Assess an upgrade

Upgrade: $@

Load `dependency-analysis`. Establish current consumer resolution and compare
release-specific behavior, peers, platform support, defaults and install hooks.
If authorized, send `source-researcher` only public version questions. Identify
required edits, a consumer-level check and the last safe rollback point. Recommend
adopt, defer or reject. Do not install packages or update files.
