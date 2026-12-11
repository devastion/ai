---
name: hammerspoon2-spoons
description: "Change or review the Spoons for Hammerspoon 2 in integrations/hammerspoon (the Pi Spoon, Pi.spoon2, and PiPilot, PiPilot.spoon2) or the user's Hammerspoon config that loads them. Use when editing init.ts and its modules, spoon.json, settings, hotkeys, RPC or hs.* calls, or fixing Spoon load errors."
---

# Hammerspoon 2 Spoons

The Spoons run in Hammerspoon 2, a macOS app that runs JavaScript in JavaScriptCore. Their sources are
`integrations/hammerspoon/<Name>.spoon2/*.ts`; each module's `.js` and `.d.ts` are built from it, except
`Pi.spoon2/payload.d.ts`, a handwritten type module the hammerspoon extension imports (edit it directly). What they do and how
users load them: `apps/docs/extensions/hammerspoon.md` (Pi) and `apps/docs/integrations/pipilot.md` (PiPilot).

## The authorities

- The Spoons guide decides how a Spoon works (`spoon.json`, `hs.spoons.load()` and `use()`, the lifecycle, `bindings`
  and `defaultHotkeys`): https://www.hammerspoon.org/2/main/js/spoons-guide.html. Read it before changing the Spoon's
  shape. If this skill disagrees with it, follow the guide and say so.
- `integrations/hammerspoon/types/hammerspoon.d.ts` decides which `hs.*` APIs exist. It is copied from the installed
  app, so it matches the version the user runs; the online guide follows `main` and can describe APIs not released
  yet. Look up every `hs.*` call there: Hammerspoon 2's API is not Hammerspoon 1's, and plausible names often do not
  exist. Refresh it with `node integrations/hammerspoon/scripts/update-types.ts [--app <path>]`.

## Rules

1. **Nothing starts at the top level.** Timers, watchers, menu bar items and power assertions are created in `start()`
   and released in `stop()`; `shutdown()` releases what must not outlive a reload.
2. **Settings are read live** from the exported object (`pi.awakeCapMinutes`) at each use, never copied into
   variables: users change them after loading.
3. **Hotkeys are the user's.** Actions go in `bindings`; Hammerspoon's generic `bindHotkeys()` binds them. Never bind a
   key, and never export a custom `bindHotkeys()` beside `bindings`.
4. **One export object.** Every setting, action and method is a property of the object `init.ts` ends with
   (`export = pi` in Pi, `export = pilot` in PiPilot), so `init.d.ts` declares it. A new setting also needs a row in the docs' settings table.
5. **Loader properties are known.** `hs.spoons.load()` adds `name`, `author`, `version`, `description` and, with
   `bindings`, `bindHotkeys` and `unbindHotkeys`; `warnUnsupported()` must not report them.
6. **Modules.** A Spoon may split into sibling files: `init.ts` imports them by relative path (`./agents` in Pi, `./rpc.js`
   in PiPilot); the emitted `require()` resolves beside the Spoon. Every `.ts` in a Spoon's directory must be in `integrations/hammerspoon/tsconfig.json`
   `include`, or oxlint types it without the Hammerspoon globals.
7. **`spoon.json`** follows `integrations/hammerspoon/schema/spoon.schema.json`. Raise `minimumHSVersion` when the
   Spoon starts using an API from a newer release.
8. **Action and setting names are a contract with the user's config.** The user's Hammerspoon 2 `init.js` (in its
   config directory, such as `~/.config/Hammerspoon2/`) passes `hotkeys` and `config` to `hs.spoons.use()`. A
   `hotkeys` key missing from `bindings` makes `bindHotkeys()` throw (`'x' isn't one of Pi's actions`), and the Spoon
   does not load. An unknown setting only logs a warning. Renaming or removing an action or setting breaks configs
   that use it: tell the user, and update the docs' action list and examples.

## The user's config

The config loads each Spoon from the `path` it names, usually the main checkout, not your worktree. Before you write
`hotkeys` or `config` into it, read `bindings` and the settings in the `init.ts` at that path. An action that exists only
on an unmerged branch throws on the next reload. Add such an action to the config only after the branch is merged, or
point `path` at the worktree for the time being and tell the user.

When the user pastes a load error, compare the names it gives with the `init.ts` at the loaded path (the
`hs.spoons: loading 'Pi' from <path>` line names it). Check whether the config or the Spoon is out of date before you
change either one.

## Verify

1. `node integrations/hammerspoon/scripts/build.ts` after every change to a Spoon's `.ts`; commit every emitted `.js` and `.d.ts`.
2. `vp run check`: it fails on stale build output (`check:generated`) and on a `spoon.json` the schema rejects
   (`check:spoon`).
3. When the change adds, renames or removes an action or setting, search the user's config for the names and tell them
   what to change. Do not edit their config unless they ask.
4. Hammerspoon cannot run here. Name the behaviour you could not exercise, and give the user the reload step: the
   Spoon loads from the main checkout's path, so they see a worktree's change only after merging, or by pointing
   `path` in their Hammerspoon config at the worktree.
