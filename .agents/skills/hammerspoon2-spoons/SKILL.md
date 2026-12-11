---
name: hammerspoon2-spoons
description: 'Change or review the Pi Spoon for Hammerspoon 2 (integrations/hammerspoon/Pi.spoon2: init.ts, spoon.json, its settings, hotkeys and hs.* calls).'
---

# Hammerspoon 2 Spoons

The Pi Spoon runs in Hammerspoon 2, a macOS app that runs JavaScript in JavaScriptCore. Its source is
`integrations/hammerspoon/Pi.spoon2/init.ts`; `init.js` and `init.d.ts` are built from it. What it does and how users
load it: `apps/docs/extensions/hammerspoon.md`.

## The authorities

- The Spoons guide decides how a Spoon works (`spoon.json`, `hs.spoons.load()` and `use()`, the lifecycle, `bindings`
  and `defaultHotkeys`): https://www.hammerspoon.org/2/main/js/spoons-guide.html. Read it before changing the Spoon's
  shape. If this skill disagrees with it, follow the guide and say so.
- `integrations/hammerspoon/types/hammerspoon.d.ts` decides which `hs.*` APIs exist. It is copied from the installed
  app, so it matches the version the user runs; the online guide follows `main` and can describe APIs not released
  yet. Look up every `hs.*` call there: Hammerspoon 2's API is not Hammerspoon 1's, and plausible names often do not
  exist.

## Rules

1. **Nothing starts at the top level.** Timers, watchers, menu bar items and power assertions are created in `start()`
   and released in `stop()`; `shutdown()` releases what must not outlive a reload.
2. **Settings are read live** from the exported object (`pi.awakeCapMinutes`) at each use, never copied into
   variables: users change them after loading.
3. **Hotkeys are the user's.** Actions go in `bindings`; Hammerspoon's generic `bindHotkeys()` binds them. Never bind a
   key, and never export a custom `bindHotkeys()` beside `bindings`.
4. **One export object.** Every setting, action and method is a property of the object `init.ts` ends with
   (`export = pi`), so `init.d.ts` declares it. A new setting also needs a row in the docs' settings table.
5. **Loader properties are known.** `hs.spoons.load()` adds `name`, `author`, `version`, `description` and, with
   `bindings`, `bindHotkeys` and `unbindHotkeys`; `warnUnsupported()` must not report them.
6. **`spoon.json`** follows `integrations/hammerspoon/schema/spoon.schema.json`. Raise `minimumHSVersion` when the
   Spoon starts using an API from a newer release.

## Verify

1. `node integrations/hammerspoon/scripts/build.ts` after every change to `init.ts`; commit `init.js` and `init.d.ts`.
2. `vp run check`: it fails on stale build output (`check:generated`) and on a `spoon.json` the schema rejects
   (`check:spoon`).
3. Hammerspoon cannot run here. Name the behaviour you could not exercise, and give the user the reload step: the
   Spoon loads from the main checkout's path, so they see a worktree's change only after merging, or by pointing
   `path` in their Hammerspoon config at the worktree.
