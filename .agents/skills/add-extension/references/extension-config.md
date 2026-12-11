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

Reading the options in the extension: `extension-config-index.md`.
