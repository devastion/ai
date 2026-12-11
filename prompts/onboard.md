---
description: Map an unfamiliar repository or directory
argument-hint: '[path]'
---

Map ${1:-this repository} for someone about to work in it. When the `subagent` tool is available, send `scout`
subagents to explore separate areas in parallel. Change no files. Report:

1. What it is: purpose, language, framework, and how it is packaged or deployed.
2. Layout: the top-level directories and what each holds.
3. Entry points: where execution starts and where requests, commands or events come in.
4. How to install, build, test, lint and run it, taken from the project's scripts and config, with the exact commands.
5. Conventions: style, naming, architecture rules, and where the docs and agent instructions live.
6. Where to start: the files to read first for a typical change.
