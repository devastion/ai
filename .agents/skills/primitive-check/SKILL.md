---
name: primitive-check
description: Check a proposed agent feature (extension, command, tool, option, skill or fork patch) against what Pi and this repo already provide, before building it; use when a request would add or change agent behaviour.
---

# Primitive check

Avoid building a second version of something Pi or this repo already has. Adapted from
[pi-primitive-check](https://github.com/spences10/my-pi/tree/main/.agents/skills/pi-primitive-check) (MIT, © Scott
Spence).

1. State the user's need apart from the proposed solution, in one sentence. Done when it names no package, event or
   API.
2. Search the installed Pi, never online docs for another version: `node_modules/@earendil-works/pi-coding-agent/`
   (`README.md`, `docs/`, `examples/extensions/`, `CHANGELOG.md`). Look for built-in commands, settings, session
   features, extension events, tools, skills and TUI APIs that cover the need. `rg` skips `node_modules`: use `rg -uu`.
   Done when you can name each overlapping primitive with its file, or say there is none.
3. Search this repo:
   - first-party extensions: `packages/*/` and their pages in `apps/docs/extensions/`, including their options;
   - third-party extensions listed in `apps/agents/agent.config.ts`;
   - bundled `skills/`, `prompts/`, `themes/` and `packages/subagents/agents/`;
   - fork patches: `apps/docs/development/fork-patches.md`;
   - work in progress: other branches under `.worktrees/` (`git worktree list`, then `git -C <path> status --short`).

   Done when each overlap is named with its path.

4. Classify, preferring the first that meets the need:
   1. use an existing Pi primitive or setting as it is;
   2. set an option of an existing extension, or document it;
   3. extend an existing package;
   4. compose existing primitives in a new extension (`../add-extension/SKILL.md`);
   5. fork patch, only for what the extension API cannot reach (`../fork-patch/references/extension-or-patch.md`);
   6. do not build it.
5. Report in the form below. When the result changes the requested scope or leaves a design choice open, ask before
   building; do not ask again for work the user already approved.

```md
Primitive check:

- User need:
- Pi primitives (file):
- Repo pieces (path):
- Overlap and risk:
- Recommendation:
- Open decisions:
```
