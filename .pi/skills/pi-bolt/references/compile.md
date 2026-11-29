# `pi-bolt compile`

Pi-Bolt 1.4.0. It builds Pi-Bolt again with the extensions installed on this machine compiled in. It needs no checkout and no tools. It works in installer-made installations on macOS and Linux. On Windows, Termux and the npm package, build in a checkout of the Pi-Bolt repository instead.

## What it takes

- the agent directory's `extensions` folder, with everything in it (a sibling `shared/` folder with no `index.ts` keeps working);
- paths in the agent directory's `extensions` setting (a relative path is from the agent directory; `-path` and `!pattern` entries turn extensions off);
- packages Pi-Bolt loads (`packages` with `piBolt.packages` applied, as `pi-bolt list` shows): npm, git and local folders. `--no-packages` leaves them out.

It does not take project `.pi/extensions` or a project's settings: pi loads those only in a trusted project, and they load from files.

## Commands

```bash
pi-bolt compile                    # what compile.json records, or everything installed
pi-bolt compile --list             # names only; downloads and builds nothing
pi-bolt compile --only a,b         # only these
pi-bolt compile --exclude x        # all but these; recorded for later compiles
pi-bolt compile --include x        # take an excluded one back
pi-bolt compile --no-exclude       # compile all, including those excluded before
pi-bolt compile --no-packages      # skip `pi-bolt install` packages
pi-bolt compile --status           # what is compiled in, what changed since
pi-bolt compile --off              # back to the release executable
pi-bolt compile --out DIR          # build into DIR, install nothing
pi-bolt compile --kit FILE --runtime FILE   # offline: archive, folder, or the bun executable
```

Names are those `--list` prints. A package also matches by name or source (`@acme/pi-tools` is listed as `acme-pi-tools`; `npm:pi-lens`) or folder; any extension matches by file or folder. An unknown name stops the compile before any download.

## Behaviour to know

- First compile of a version downloads the release's runtime and compile kit (37 MB macOS, 51–52 MB Linux) from GitHub, checks them against the signed `SHA256SUMS`, and keeps them in `~/.pi-bolt/cache`. Later compiles need no network.
- Time: about 20 s (JIT-off), 40 s (JIT build).
- The new executable replaces the installed one. The old one is kept: `pi-bolt update --rollback` restores it.
- A compiled-in extension stands in for its installed copy only while that copy is unchanged (size and mtime of each bundled module and nearby `package.json`). A changed one loads from files with a warning to compile again. Files an extension writes into its own folder do not count as a change.
- An extension the compiler cannot build (unresolved static import, function over 256 KB, fails to start in the new build) is left out with a line naming it. It loads from files. These are found again each compile and not recorded.
- `/reload` calls a compiled-in extension's factory again with the module state it had. Keep state in the factory.
- `pi-bolt doctor`, `compile` and `update --rollback` run no extension code, so a broken extension cannot block them.
- A compile works in `.compile-*` beside the installation (beside `--out` with `--out`). A failure leaves `compile.log` there (`<DIR>.compile.log` with `--out`).
- `pi-bolt update` installs the release build with no extensions compiled in. `compile.json` is kept, so `pi-bolt compile` compiles the same set into the new build.
- Compiled-in extensions are built-ins named `builtin:<name>`. `-builtin:<name>` in the `extensions` setting turns one off. A run-time copy of the same extension replaces the compiled one without a conflict.

## Where pi's own packages come from

Extensions import `@earendil-works/pi-coding-agent`, `pi-ai`, `pi-agent-core`, `pi-tui` and `typebox`. Pi-Bolt gives every module its own copy of those, and the old names (`@mariozechner/*`, `@sinclair/typebox`). List them as `peerDependencies`, never `dependencies`, or a second copy breaks `instanceof` and registries.
