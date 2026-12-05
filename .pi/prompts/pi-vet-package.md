---
description: Decide whether to install a third-party pi package or build the feature ourselves
argument-hint: "<npm-or-git source> [version]"
---
<source>$1</source>
<version>${2:-latest}</version>

If <source> is empty, ask me for the package and stop. Never install the package.

1. Run the `researcher` subagent and wait for it: what the package does, latest version and publish date, maintainer activity, open security issues, licence.
2. To read the source, ask "Download <source>@<version> into a temp directory outside the repo, for reading only?" and stop until I answer. On approval, unpack it there.
3. From the source, list: tools, commands, events and flags it registers; built-in tools it overrides; files it reads or writes; network calls; child processes; runtime dependencies; whether it lists pi packages as `peerDependencies`.
4. From the workspace root, check collisions in `agent/extensions/`, `agent/config.ts` (`packages` and `piBolt.packages`), and the project and generated resource sources. Use the `pi-bolt` skill to assess compiled compatibility from source; mark it unverified unless it was actually tested. Don't change an active Pi profile.

Show me first a verdict: install (pinned as `npm:<pkg>@<version>`), build it ourselves, or skip, with the three reasons that decided it. Then the findings from steps 1, 3 and 4, risks first. Delete the temp directory at the end.
