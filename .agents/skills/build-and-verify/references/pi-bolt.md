# Pi-Bolt in this repo

Read these upstream docs in the submodule (they move with `vendor/pi-bolt`):

- `vendor/pi-bolt/docs/BUILDING.md`: runtime, `vendor/pi-bolt/scripts/prepare-pi.sh`, `vendor/pi-bolt/scripts/build-pi.sh` options, training profiles.
- `vendor/pi-bolt/docs/PLUGINS.md`: compiling plugins in, the compatibility checklist, AOT limits.
- `vendor/pi-bolt/docs/TROUBLESHOOTING.md`: build and runtime failures.

How `scripts/build-bin.ts` uses Pi-Bolt. Once: resolve `apps/agents/agent.config.ts` (`.stage/resolved.json`), deploy
`@devastion/plugins` to `.stage/plugins`, build the fork, fetch the runtime (if an agent uses `pi-bolt`). Then per agent,
one at a time (build-pi.sh stages plugins inside the fork, in `packages/coding-agent/.pibolt-plugins`):

| Step           | Command                                                                                                 | Why                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build the fork | `PIBOLT_PI=<abs vendor/pi> vendor/pi-bolt/scripts/prepare-pi.sh`                                        | `npm ci --ignore-scripts` + `npm run build:offline`, logged to `vendor/pi-bolt/.work/prepare-pi.log`. `--dir` is ignored without `--tag`; `PIBOLT_PI` selects the tree. |
| Runtime        | `vendor/pi-bolt/scripts/fetch-runtime.sh --version bolt-v<VERSION>`                                     | The default is the latest release; pin the one matching the submodule.                                                                                                  |
| Manifest       | `cp -al .stage/plugins .stage/<name>/plugins`, then `apps/agents/scripts/gen-plugins.ts --agent <name>` | The shared deploy, hard-linked; the manifest is deleted and written as a new file with the agent's extensions.                                                          |
| Compile        | `vendor/pi-bolt/scripts/build-pi.sh --pi <abs vendor/pi>`                                               | The fork (Pi-Bolt's tree plus our patches), not the Pi-Bolt checkout.                                                                                                   |
|                | `--plugins <abs .stage/<name>/plugins/plugins.ts>`                                                      | Pi-Bolt copies the manifest's folder, so the manifest sits at the deploy root beside `node_modules/`.                                                                   |
|                | `--profile <abs vendor/pi-bolt/profiles/pi-<version>>`                                                  | Runtime `pi-bolt`: startup layout recorded by Pi-Bolt; approximate for our patches.                                                                                     |
|                | `--stable`                                                                                              | Runtime `pi`: stock Bun (`PIBOLT_STABLE_BUN`, default `bun`, ≥ 1.4.2), no AOT, no profile, no macOS launcher. Same plugins and assets.                                  |
|                | `--out <abs apps/agents/dist/<name>>`                                                                   | Keep the executable next to its assets.                                                                                                                                 |
| Brand          | output `package.json`: `piConfig.name`, `piConfig.configDir`, `bin`                                     | Pi reads `piConfig` beside the executable at startup (`getPackageDir()`), in both runtimes; the fork keeps upstream's.                                                  |
| Defaults       | `defaults/settings.json`, `defaults/extensions.json`, `extensions.schema.json`                          | From the resolved agent; the lowest settings / extensions layers (fork patch `bundled-defaults`).                                                                       |
| Rename         | `mv dist/<name>/pi dist/<name>/<name>`                                                                  | On macOS a `pi-bolt` `pi` is a launcher; `pi-bin`, `pi-bin.hot`, `pi-spawn` keep their names (`vendor/pi-bolt/scripts/lib/darwin-launcher.c`).                          |

Fallback if branding ever stops taking effect from the output (a Pi-Bolt release that freezes `piConfig` into the
prebuilt heap): build each agent from a hard-linked overlay of the fork (`cp -al vendor/pi .stage/<name>/pi`), delete the
overlay's `packages/coding-agent/package.json` and write a branded one (never edit it in place: it is a hard link to
`vendor/pi`), and pass `--pi .stage/<name>/pi`.
