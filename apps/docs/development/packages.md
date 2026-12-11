---
sidebarTitle: Packages
---

# Packages are deep modules

Each package here hides a lot of behaviour behind a small interface: its **entry points**, the files its
`package.json` `exports` names. Everything else in the package is private to it. `vp run lint:boundaries`
(dependency-cruiser, `lint/boundaries.ts`; part of `vp run check`) enforces this.

```
packages/<name>/
  package.json      "exports": { ".": "./src/index.ts", "./config": "./src/config.ts" }  ← the entry points
  src/index.ts      entry point (the extension's factory)
  src/config.ts     entry point (its options schema)
  src/…             implementation: private, free to import each other
  tests/            the package's own tests: may import its private files too
```

New extensions get this shape from the add-extension skill (`.agents/skills/add-extension/`). Two packages are libraries
rather than extensions: `@devastion/config` ([Config library](./config)) and `@devastion/ui` ([UI kit](./ui)), which
every extension uses to ask the user and show state. `tools/git` (`@devastion/git`) is a third, a pure Node library for
git queries, Task worktrees and the write operations behind the `git_*` tools; it imports no Pi package, so any package
can use it.

`bisect(cwd, good, bad, probe)` in `@devastion/git` is the git-regression-tracing skill's `scripts/bisect.sh` as a
function. It refuses unless `good` is an ancestor of `bad`, the probe fails at `bad` and passes at `good`, then runs
`git bisect` in a temporary detached worktree it always removes, so the caller's checkout, branch and bisect state stay
as they were. It runs the probe itself at each step (exit 0 good, 125 skip, 1–127 bad, anything else stops the search,
as `git bisect run` does) and returns the first bad commit, or `remaining` when only skipped commits are left, with
each step's verdict.

**Integrations** (`integrations/<host>/`) are workspace packages that run in another program, never in an agent. Each
has its own `tsconfig.json` for its host's runtime and is left out of the root one. An extension that talks to one
imports only its type entry points, which compile away: `@devastion/hammerspoon` imports `AgentPayload` from
`@devastion/hammerspoon-spoon/payload` as a dev dependency, so the message has one definition.

**Import a package only through its entry points.** Use its package name (`@devastion/config/extension`), never a
relative path into another package (`../../config/src/merge.ts`). Code in `apps/` and `tools/` follows the same rule.

**Inside a package, files import each other freely.** A package's tests may import its private files, but other
packages only through their entry points. Nothing outside a package's `tests/` imports from it.

**No dependency cycles.**

**Prefer several small entry points to a barrel.** To expose something new, add a file and an `exports` entry for it
(as `./config` does) instead of re-exporting a whole subtree through `src/index.ts`. A new entry point widens the
package's interface, so add one only when another package needs it.
