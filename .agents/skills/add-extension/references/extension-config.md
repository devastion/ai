# Extension options (`extensions.json`)

Every first-party extension exposes its user options through `extensions.json`, under a key equal to its short package
name. The helper: `packages/config/src/extension.ts`.

## `src/config.ts`

```ts
import { Type } from 'typebox';
import type { Static } from 'typebox';

export const name = 'plan-mode'; // the extensions.json key: the short package name

export const schema = Type.Object(
  {
    enabled: Type.Boolean({
      default: true,
      description:
        'Whether the /plan command and --plan flag are available (takes effect on /reload).',
    }),
  },
  { additionalProperties: false },
);

declare module '@devastion/config' {
  interface ExtensionConfigs {
    'plan-mode': Static<typeof schema>;
  }
}
```

Rules:

- Imports `typebox` and `@devastion/config` (types only), **nothing from Pi**: the build loads this file
  (`apps/agents/scripts/resolve-config.ts`, `gen-extensions-schema.ts`) to validate `agent.config.ts` and generate the
  JSON Schema.
- Every property has a `default` and a `description`. `defineExtensionConfig` throws at load when a default is missing.
- `additionalProperties: false`, so typos in a user's file are reported.
- The augmentation makes `defineConfig` in `apps/agents/agent.config.ts` type-check the extension's name in `extensions`
  and its options in `extensionSettings` (`vp run check` fails on a typo).
- The package exports it as `"./config": "./src/config.ts"`.

## `src/index.ts`

```ts
import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';

export default function extension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  config.get(); // merged, validated, complete
  config.onChange((next, prev) => {}); // after a live reload changed the value; returns an unsubscribe function
  config.sources(); // { enabled: 'user', ... }: the layer each top-level value came from
  config.files(); // the files read per layer
}
```

Options that could weaken the safety gate or run commands outside it are tighten-only: pass
`mergeProject: (part, below) => …` to `defineExtensionConfig`, which receives the project file's part and the merged value
below it and returns what to merge, so a project file can only make them stricter (`packages/safety-gate/src/merge.ts`).

Layers, lowest first, deep-merged per extension key (arrays replace):

| Layer     | File                                      | Notes                                                         |
| --------- | ----------------------------------------- | ------------------------------------------------------------- |
| `default` | the schema's defaults                     |                                                               |
| `bundled` | `<package dir>/defaults/extensions.json`  | the agent's `extensionSettings`, written by the build         |
| `user`    | `<getConfigDir()>/extensions.json`        | XDG config dir, `~/<configDir>`, or `<NAME>_CODING_AGENT_DIR` |
| `project` | `<cwd>/<CONFIG_DIR_NAME>/extensions.json` | only when `ctx.isProjectTrusted()`                            |

Behaviour of the helper:

- A missing or empty file, or one without the key, is normal. A layer whose value fails the schema, or a file with a JSON
  syntax error, gives one warning (file and JSON path, or line and column) through `ctx.ui.notify` (stderr in print and
  JSON mode), and that layer's last valid value stays in use (none at startup). Unknown top-level keys only warn.
- Live reload in TUI and RPC mode: it watches the user and project config directories (not the files: they may not exist
  or be replaced atomically), debounces 200 ms, and calls `onChange` only when the merged value changed. Watchers stop on
  `session_shutdown`. If `fs.watch` fails it polls once a second while a session runs. The session's first load is silent.
- On `session_start` it copies `<package dir>/extensions.schema.json` into the config dir when it differs. It never
  creates or edits `extensions.json`.
- Paths come only from `getConfigDir()`, `getPackageDir()` and `CONFIG_DIR_NAME`. Extensions never read
  `extensions.json` themselves: the Oxlint rule `paths/no-extensions-json` fails on the name in a string
  in `packages/` outside `packages/config`.

Third-party extensions keep their own configuration; no adapters.
