# Pi-Bolt in this repo

Read these upstream docs in the submodule (they move with `vendor/pi-bolt`):

- `vendor/pi-bolt/docs/BUILDING.md`: runtime, `vendor/pi-bolt/scripts/prepare-pi.sh`, `vendor/pi-bolt/scripts/build-pi.sh` options, training profiles.
- `vendor/pi-bolt/docs/PLUGINS.md`: compiling plugins in, the compatibility checklist, AOT limits.
- `vendor/pi-bolt/docs/TROUBLESHOOTING.md`: build and runtime failures.

How `scripts/build-bin.sh` uses Pi-Bolt:

| Step           | Command                                                             | Why                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build the fork | `PIBOLT_PI=<abs vendor/pi> vendor/pi-bolt/scripts/prepare-pi.sh`    | `npm ci --ignore-scripts` + `npm run build:offline`, logged to `vendor/pi-bolt/.work/prepare-pi.log`. `--dir` is ignored without `--tag`; `PIBOLT_PI` selects the tree. |
| Runtime        | `vendor/pi-bolt/scripts/fetch-runtime.sh --version bolt-v<VERSION>` | The default is the latest release; pin the one matching the submodule.                                                                                                  |
| Compile        | `vendor/pi-bolt/scripts/build-pi.sh --pi <abs vendor/pi>`           | The fork (Pi-Bolt's tree plus our patches), not the Pi-Bolt checkout.                                                                                                   |
|                | `--plugins <abs .stage/plugins/plugins.ts>`                         | Pi-Bolt copies the manifest's folder, so the manifest sits at the deploy root beside `node_modules/`.                                                                   |
|                | `--profile <abs vendor/pi-bolt/profiles/pi-<version>>`              | Startup layout recorded by Pi-Bolt; approximate for our patches.                                                                                                        |
|                | `--out <abs apps/cli/dist>`                                         | Keep the executable next to its assets.                                                                                                                                 |
|                | `--stable` (optional)                                               | Stock Bun, no AOT: the fallback when the runtime fails.                                                                                                                 |
| Rename         | `mv dist/pi dist/<name>`                                            | On macOS `pi` is a launcher; `pi-bin`, `pi-bin.hot`, `pi-spawn` keep their names (`vendor/pi-bolt/scripts/lib/darwin-launcher.c`).                                      |
