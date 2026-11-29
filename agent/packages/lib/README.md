# @devastion/pi-lib

Shared code for the extensions and generators under `agent/`. It is a pnpm workspace package, so
import it by name:

```ts
import { isRecord, renderMarkdown } from '@devastion/pi-lib';
import { readJsonFile } from '@devastion/pi-lib/config'; // imports pi
import { createFakePiCore } from '@devastion/pi-lib/testing'; // imports vitest, tests only
```

The root entry holds the light modules. `config` and `testing` have their own subpaths, because
they pull in pi (1 400+ modules) and vitest.

| Module     | Contents                                                                     |
| ---------- | ---------------------------------------------------------------------------- |
| `markdown` | Markdown document builder and frontmatter renderer                           |
| `guards`   | `isRecord`, `isStrings`, `isCount`, `isSeconds`, `isPositive`, `readField`, `describeError` |
| `shell`    | `segments`, `tokenize` (words, redirects and `&` of simple commands), `UNPARSABLE` |
| `config`   | `agentConfigPath`, `readJsonFile`, `isMissingFile`, `createConfigLoader`, `createLayeredConfigLoader` |
| `events`   | Event channel names shared between extensions (`ssh/status/v1`, `guard/support/v1`, `process/status/v1`, `plan-mode/status/v1`, `plan-mode/status/request/v1`) |
| `ansi`     | `ANSI_PATTERN`, `stripAnsi`                                                  |
| `secrets`  | Secret globs, token regexes, `redactTokens`                                  |
| `testing`  | `createFakePiCore`, `createUiRecord`, `recordingUi`, `deferred` (test only) |

`testing` imports `vitest`. Production code must not import it. `tsconfig.build.json` excludes it.
