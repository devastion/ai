# Extensions (pi 1.7.0)

Sections: Layout · Testing · Entry point · Events · registerTool · registerCommand · Shortcuts, flags, MCP · Messages and entries · ctx · pi.exec · Hot reload · Recipes (guard, diagnostics, todo state, plan mode, compaction, per-turn context, notify, reload, MCP, nested tool calls).

## Layout

Start from `templates/extension/`:

```
<name>/
├── index.ts          # entry pi discovers as <dir>/index.ts; re-exports src/index.ts
├── src/index.ts      # default export (pi: ExtensionAPI) => void; keep pure logic exported for tests
├── tests/
│   ├── fake-pi.ts    # records registrations; throws on unimplemented pi methods
│   └── index.test.ts
├── package.json      # pi manifest, peerDependencies, scripts
└── tsconfig.json     # strict, noEmit, erasableSyntaxOnly
```

Install it by placing the folder in `~/.pi/agent/extensions/` (global) or `.pi/extensions/` (project), or with `pi install ./<name>`. The manifest points to the same `./index.ts`.

- Import local files with the `.ts` extension (`./src/index.ts`). Node type stripping and `allowImportingTsExtensions` both need it.
- Write erasable TypeScript only: no `enum`, no `namespace`, no constructor parameter properties. `erasableSyntaxOnly` enforces this.
- Use `import type` for anything from `@earendil-works/pi-coding-agent` that is only a type, so tests don't need pi at runtime.
- Runtime dependencies go in `dependencies`. Host packages go in `peerDependencies` (`"*"`) and in `devDependencies` for types and tests.

## Testing

Run `pnpm run typecheck` and `pnpm test` (Vitest, `vitest run`).

- In this repo, build `tests/fake-pi.ts` on `createFakePiCore` and load the extension against `core.api`. Exercise registrations through `core.tools`, `core.command(name, args, ctx)` or `core.emit(event, payload, ctx)`.
- Supply a context with only the fields the extension needs. Use `recordingUi` to capture notifications and status; test the `hasUI: false` path of every dialog.
- Move logic that doesn't depend on Pi (parsing, state rebuild, matching) into pure functions and test them directly when wiring tests don't cover the edge cases.
- If a method is missing from the shared fake, inject the test double through `createFakePiCore({ api: … })` in the extension's harness. Keep extension-specific test doubles out of shared code.
- Tests check what the extension does. They don't replace loading it in pi: still run `/reload` and trigger the behaviour once.

## Entry point

```typescript
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  isToolCallEventType, isBashToolResult, CONFIG_DIR_NAME,
  truncateHead, truncateTail, truncateLine, formatSize,
  DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { StringEnum } from "@earendil-works/pi-ai";
import { Text, Box } from "@earendil-works/pi-tui";

export default function (pi: ExtensionAPI) {
  // register tools, commands, shortcuts, flags and MCP servers; subscribe to events
}
// The factory may be async. Pi awaits it before session_start.
```

- `@earendil-works/pi-ai` no longer re-exports `Type`, `Static` or `TSchema`. Import them from `typebox`. The legacy `@mariozechner/*` and `@sinclair/typebox` names still resolve.
- Auto-discovered extensions (`~/.pi/agent/extensions/`, `.pi/extensions/`) reload with `/reload`. `settings.json` also accepts `extensions` paths and `packages`.

## Events — `pi.on(name, async (event, ctx) => result)`

Notification events ignore return values. `tool_call`, `input` and `user_bash` gate the operation. Chained events (`input`, `context`, `tool_result`, …) pass each handler's output to the next.

### Startup and session
| Event | Payload | Return |
|---|---|---|
| `project_trust` | `cwd` | `{ trusted: "yes"\|"no"\|"undecided", remember? }` |
| `resources_discover` | `cwd`, `reason` | `{ skillPaths?, promptPaths?, themePaths? }` |
| `session_start` | `reason`, `previousSessionFile?` | — |
| `session_shutdown` | `reason`, `targetSessionFile?` | — (cleanup) |
| `session_info_changed` | `name` | — |
| `session_before_switch` | `reason`, `targetSessionFile?` | `{ cancel: true }` |
| `session_before_fork` | `entryId`, `position` | `{ cancel }` |
| `session_before_compact` | `preparation`, `branchEntries`, `customInstructions`, `reason`, `willRetry`, `signal` | `{ cancel }` or `{ compaction: { summary, firstKeptEntryId, tokensBefore, usage? } }` |
| `session_compact` | `compactionEntry`, `fromExtension`, `reason`, `willRetry` | — |
| `session_compact_failed` **(new)** | `reason`, `errorMessage?`, `aborted`, `willRetry`, `fromExtension` | — |
| `session_before_tree` | `preparation` | `{ cancel }` or `{ summary }` |
| `session_tree` | `newLeafId`, `oldLeafId`, `summaryEntry`, `fromExtension` | — (rebuild branch state here too) |

### Input
`input`: `text`, `images`, `source` (`interactive`\|`rpc`\|`extension`), `streamingBehavior?`. It sees raw text before template/skill expansion.
Return `{ action: "continue" }`, `{ action: "transform", text, images? }` or `{ action: "handled" }`.

### Agent and turn lifecycle
| Event | Payload → return |
|---|---|
| `before_agent_start` | `messageType`, `prompt`, `images`, `message`, `systemPrompt`, `systemPromptOptions` → `{ message?, systemPrompt? }` |
| `agent_start` | — |
| `agent_end` | `messages`. **Not final**; pi may still continue |
| `agent_before_settle` **(new)** | `entries`, `continue` → `{ entries?, continue? }`. Last chance to make the agent keep going |
| `agent_settled` | `aborted`. The final idle signal |
| `turn_start` | `turnIndex`, `timestamp` |
| `turn_end` | `turnIndex`, `message`, `toolResults`, `messageEntryId`, `toolResultEntryIds`, `outcome`, `entries`, `continue`, `context` → `{ entries?, continue? }` |
| `message_start` / `message_end` | `message`; `message_end` may return `{ message }` with the same role |
| `message_update` | `message`, `assistantMessageEvent` |
| `context` | `messages` → `{ messages }` for this LLM call only |
| `context_with_system` **(new)** | full transcript → `{ messages }`. Index 0 must stay a system message; removing one removes its tool declarations |
| `before_provider_headers` | mutate `event.headers` in place (`null` deletes) |
| `before_provider_request` | `payload` → new payload or `undefined` |
| `after_provider_response` | `status`, `headers`. Also fires on 4xx/5xx and each retry |
| `provider_stream_event` **(new)** | `provider`, `api`, `model`, `data` (read-only) |
| `cache_warming_decision` **(new)** | `warmCost`, `missCost`, `continuationProbability`, `action` → `{ action: "warm"\|"stop" }` |

### Tools
| Event | Notes |
|---|---|
| `tool_call` | `toolName`, `toolCallId`, `input` (mutable, not revalidated) → `{ block: true, reason?, terminate? }` |
| `tool_result` | `toolName`, `toolCallId`, `input`, `parentToolCallId?`, `content`, `details`, `structuredContent`, `isError`, `usage` → partial patch of those fields |
| `tool_execution_start` / `_update` / `_end` | observation only. `_end` has `result`, `isError`, `durationMs?` (only if the tool ran) |

Narrow inputs with `isToolCallEventType("bash", event)`. Built-in tool names: `read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, `ls`. The `edit` input is `{ path, edits: [{ oldText, newText }] }`. Input fields for `read` and `write` are not documented, so inspect them with `pi.getAllTools()`.

### Other
- `user_bash` (`!` / `!!`): `command`, `excludeFromContext`, `cwd` → `{ operations }`, `{ result }` or `undefined`.
- `model_select`: `model`, `previousModel?`, `source` (`set`\|`cycle`).
- `thinking_level_select`, `ui_prompt_start` / `ui_prompt_end`, `mcp_servers_change` (`servers`): notification only.

## Inter-extension events

Use `pi.on` for lifecycle and tool hooks from Pi. Use the native `pi.events.on` and `pi.events.emit` for messages between extensions. Keep the unsubscribe function when a listener belongs to a session or another shorter lifecycle.

- Define shared, repo-owned channel names and useful payload types in [`agent/packages/lib/events/`](../../../../agent/packages/lib/events/index.ts). Use `<ext>/<topic>/v<n>` for new channels. Keep existing wire names and externally owned channels unchanged. For an intentionally breaking contract, add a new version and plan the migration before retiring the old one.
- Type-check what the publisher emits. Treat received payloads as `unknown`; validate the fields the subscriber uses. A publisher may guarantee more than a compatible reader requires. Keep UI, state, defaults and cancellation in the consuming extension.
- Reuse helpers that encapsulate behavior such as validation, a status request, or best-effort delivery. Do not wrap the whole bus or swap in a helper whose behavior differs from the original listener.
- Test the boundary on the real Pi event bus, available as `createFakePiCore().events` in extension tests. Keep selected raw channel literals in interoperability tests so a shared constant cannot hide a wire rename. When ordering matters, assert what is observable before `emit` returns.

**Plan approval:** [`readonly`](../../../../agent/extensions/readonly/src/submit.ts) emits the original steps and a mutable `pending` array. [`todo`](../../../../agent/extensions/todo/src/index.ts) parses the fields it needs and schedules seeding, registering its promise in that same array before `emit` returns. Then `readonly` awaits the registered work. Keep the array identity, the synchronous registration and the consumer's session and cancellation checks. Do not confuse awaiting those promises with awaiting the bus.

**SSH status:** [`header`](../../../../agent/extensions/header/src/controller.ts) subscribes, installs the header, then requests status, because the reply can arrive inline. It keeps its fallback and unsubscribes at shutdown. [`process`](../../../../agent/extensions/process/src/follow.ts) reuses the request helper but keeps its own listener: malformed status still triggers tool-availability reconciliation there.

## `pi.registerTool`

```typescript
pi.registerTool({
  name: "my_tool",
  label: "My Tool",
  description: "What it does (shown to the LLM)",
  promptSnippet: "One-line entry for the Available tools section",
  promptGuidelines: ["Use my_tool when the user asks for X."], // each must name the tool
  parameters: Type.Object({
    action: StringEnum(["list", "add"] as const),
    text: Type.Optional(Type.String()),
  }),
  defaultActive: true,      // false = registered inactive
  exposure: "direct",       // see below
  async execute(toolCallId, params, signal, onUpdate, ctx) {
    onUpdate?.({ content: [{ type: "text", text: "Working..." }], details: undefined });
    return {
      content: [{ type: "text", text: "Done" }], // model-facing
      details: undefined,                        // rendering + state; same type in every result
      // isError: true,         // marks failure but keeps details for rendering
      // structuredContent: {}, // pair with outputSchema; programmatic callers get this
      // terminate: true,       // skip the follow-up LLM call if every result in the batch terminates
      // usage,                 // nested LLM usage
    };
  },
  renderCall(args, theme, context) { return new Text(theme.fg("toolTitle", "my_tool"), 0, 0); },
  renderResult(result, { expanded, isPartial }, theme, context) {
    return new Text(isPartial ? "…" : theme.fg("success", "✓"), 0, 0);
  },
});
```

- **Errors:** throw, or return `isError: true`.
- **`exposure`:** `direct` (default; declared and callable while active), `model-only` (declared, never callable), `codemode` (callable when registered, listed by the `codemode` tool, not declared), `deferred` (like `codemode` but findable through `tool_search`), `hidden` (unreachable).
- **Validation:** pi-schema validates the parameters as JSON Schema; TypeBox-only refinements are not run.
- **Overriding built-ins:** register the same name. Renderers are inherited per slot; `promptSnippet`/`promptGuidelines` are not. `--no-builtin-tools` starts with none.
- **Nested calls:** `ctx.executeTool(name, args, { signal, onUpdate })` never rejects on tool failure; it returns `isError: true`. `ctx.tools` lists callable tools.
- **Active set:** `pi.getActiveTools()`, `pi.getAllTools()`, `pi.setActiveTools(names)` (ignores unknown and `hidden` tools).

## `pi.registerCommand`

```typescript
pi.registerCommand("deploy", {
  description: "Deploy to an environment",
  getArgumentCompletions: (prefix) => {
    const items = ["dev", "staging"].filter((e) => e.startsWith(prefix)).map((e) => ({ value: e, label: e }));
    return items.length > 0 ? items : null;
  },
  handler: async (args, ctx) => { ctx.ui.notify(`Deploying ${args}`, "info"); },
});
```

Command-only `ctx`: `waitForIdle()`, `newSession()`, `fork()`, `navigateTree()` (rejects on conflict), `switchSession()`, `reload()`, `getSystemPromptOptions()`. If two extensions register the same command name, they become `/name:1`, `/name:2`.

## Shortcuts, flags, MCP

```typescript
pi.registerShortcut("ctrl+shift+p", { description: "Toggle plan mode", handler: async (ctx) => {} });
pi.registerFlag("plan", { description: "Start in plan mode", type: "boolean", default: false });
pi.getFlag("plan");

pi.registerMcpServer("jira", { url: "https://mcp.example.com/jira", exposure: "codemode" }); // same shape as an mcp.json entry
pi.unregisterMcpServer("jira"); pi.getMcpServers();
```

MCP registrations are not saved, so register them on every load.

## Messages and entries

```typescript
pi.sendMessage({ customType: "my-ext", content: "text", display: true, details: {} },
  { triggerTurn: true, deliverAs: "steer" });          // "steer" | "followUp" | "nextTurn"
pi.sendUserMessage("text", { deliverAs: "followUp", expandPromptTemplates: true });
pi.appendEntry("my-state", { count: 42 });             // persisted, NOT sent to the LLM
pi.registerEntryRenderer("my-state", (entry, { expanded }, theme) => new Text("…", 0, 0));
```

Other methods: `setSessionName`/`getSessionName`, `setLabel`, `getCommands`, `getSettings`, `setModel`, `getThinkingLevel`/`setThinkingLevel`, `registerProvider`/`unregisterProvider`, `registerVirtualModel`, `registerMessageRenderer`, `registerToolRenderer`, `registerMarkdownTransformer`, and `pi.events` (an event bus shared between extensions).

## `ctx` (every handler)

- `ctx.ui`: `select`, `confirm`, `input`, `editor`, `notify(msg, "info"|"warning"|"error")`, `setStatus(id, text|undefined)`, `setWidget(id, lines|factory|undefined, { placement? })`, `custom()`. Dialogs accept `{ timeout }`, `{ signal }` and `blockedKind`.
- `ctx.hasUI` (false in print/JSON), `ctx.mode` (`tui`|`rpc`|`json`|`print`), `ctx.cwd`, `ctx.isProjectTrusted()`.
- `ctx.sessionManager` (read-only): `getEntries()`, `getBranch()`, `getLeafId()`, `getSessionFile()`.
- `ctx.model`, `ctx.modelRegistry`, `ctx.thinkingLevel`, `ctx.scopedModels`.
- `ctx.signal` (undefined outside active turns), `ctx.isIdle()`, `ctx.abort()`, `ctx.shutdown()`, `ctx.getContextUsage()`, `ctx.compact()`, `ctx.getSystemPrompt()`.

### `ctx.ui.custom` (TUI only)

```typescript
const ok = await ctx.ui.custom<boolean>((tui, theme, keybindings, done) => ({
  render(width) { return ["Confirm? (enter)"]; },
  handleInput(data) { if (keybindings.matches(data, "tui.select.confirm")) done(true); },
  invalidate() {},
}));
```

Pass `{ overlay: true }` for a floating modal.

## `pi.exec`

```typescript
const r = await pi.exec("git", ["status"], { signal, timeout: 5000, cwd, maxBuffer });
// r.stdout, r.stderr, r.code (128 + signal number if killed by a signal), r.killed, r.truncated
```

## Hot reload

`await ctx.reload()` (command only) emits `session_shutdown`, then `session_start` with `reason: "reload"`. To reload from a tool, have the tool set a flag; then in `agent_settled`, call `pi.sendUserMessage("/reload-runtime", { expandPromptTemplates: true })`.

## Recipes

Copy the closest one and adapt it. Anything marked **VERIFY** is an assumption not confirmed by the docs. Check it against the installed version before you rely on it.

### Guard: block or confirm dangerous bash and secret reads

```typescript
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";

const DANGEROUS = [/\brm\s+-[a-z]*r[a-z]*f/i, /git\s+push\s+.*--force/, /git\s+reset\s+--hard/, /\bmkfs\b/, /\bdd\s+if=/];
const SECRET = /(^|\/)\.env(\.|$)|id_rsa|\.pem$/;

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (isToolCallEventType("bash", event)) {
      const cmd = event.input.command;
      if (!DANGEROUS.some((re) => re.test(cmd))) return;
      if (!ctx.hasUI) return { block: true, reason: `Blocked without UI: ${cmd}` };
      const ok = await ctx.ui.confirm("Dangerous command", cmd);
      return ok ? undefined : { block: true, reason: "Denied by user" };
    }
    if (event.toolName === "read") {
      const path = String((event.input as { path?: unknown }).path ?? ""); // VERIFY: built-in read input field name
      if (SECRET.test(path)) return { block: true, reason: `Secret file read blocked: ${path}` };
    }
  });
}
```

Regex guards are easy to get around (`bash -c`, variables, `find -delete`). Treat this as a guard against accidents, not a sandbox. On Windows, also cover the built-in `powershell` tool.

### Diagnostics after edits

```typescript
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";

export default function (pi: ExtensionAPI) {
  pi.on("tool_result", async (event, ctx) => {
    if (event.isError || (event.toolName !== "edit" && event.toolName !== "write")) return;
    const rel = (event.input as { path?: string }).path; // edit: documented as `path`; write: VERIFY
    if (!rel) return;
    const file = resolve(ctx.cwd, rel);

    let r;
    if (/\.(ts|tsx|mts|cts)$/.test(file)) r = await pi.exec("npx", ["tsc", "--noEmit", "--pretty", "false"], { signal: ctx.signal, timeout: 60_000 });
    else if (file.endsWith(".py")) r = await pi.exec("ruff", ["check", "--output-format", "concise", file], { signal: ctx.signal, timeout: 30_000 });
    else return;
    if (r.code === 0) return;

    const out = (r.stdout + r.stderr).split("\n").filter((l) => l.includes(rel)).slice(0, 40).join("\n");
    if (!out) return;
    return { content: [...event.content, { type: "text", text: `\n<diagnostics>\n${out}\n</diagnostics>` }] };
  });
}
```

`tsc --noEmit` checks the whole project, so on large repos debounce it or run it once per turn in `turn_end`. The filter above keeps only errors in the edited file.

### Branch-aware state (todo list)

```typescript
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { StringEnum } from "@earendil-works/pi-ai";

type Todo = { text: string; done: boolean };

export default function (pi: ExtensionAPI) {
  let todos: Todo[] = [];
  const render = (ctx: ExtensionContext) =>
    ctx.ui.setWidget("todo", todos.length ? todos.map((t, i) => `${t.done ? "✓" : "○"} ${i + 1}. ${t.text}`) : undefined);

  const rebuild = async (_e: unknown, ctx: ExtensionContext) => {
    todos = [];
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "todo") {
        todos = entry.message.details?.todos ?? todos;
      }
    }
    render(ctx);
  };
  pi.on("session_start", rebuild);
  pi.on("session_tree", rebuild); // branch navigation changes which todo state applies

  pi.registerTool({
    name: "todo",
    label: "Todo",
    description: "Manage the task list for the current work. Returns the full list.",
    promptGuidelines: ["Use todo to plan multi-step work and mark items done as you finish them."],
    parameters: Type.Object({
      action: StringEnum(["add", "done", "clear"] as const),
      text: Type.Optional(Type.String()),
      index: Type.Optional(Type.Number({ description: "1-based index for done" })),
    }),
    async execute(_id, p, _signal, _onUpdate, ctx) {
      if (p.action === "add") {
        if (!p.text) throw new Error("text is required for add");
        todos = [...todos, { text: p.text, done: false }];
      } else if (p.action === "done") {
        const i = (p.index ?? 0) - 1;
        if (!todos[i]) throw new Error(`No todo at index ${p.index}`);
        todos = todos.map((t, j) => (j === i ? { ...t, done: true } : t));
      } else todos = [];
      render(ctx);
      const text = todos.map((t, i) => `${i + 1}. [${t.done ? "x" : " "}] ${t.text}`).join("\n") || "(empty)";
      return { content: [{ type: "text", text }], details: { todos } };
    },
  });
}
```

### Plan mode (read-only tool set)

```typescript
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  let saved: string[] | undefined;

  pi.registerCommand("plan", {
    description: "Toggle read-only plan mode",
    handler: async (_args, ctx) => {
      if (saved) {
        pi.setActiveTools(saved);
        saved = undefined;
        ctx.ui.setStatus("plan", undefined);
        ctx.ui.notify("Plan mode off", "info");
        return;
      }
      saved = pi.getActiveTools();
      const all = new Set(pi.getAllTools().map((t) => t.name));
      pi.setActiveTools(["read", "grep", "find", "ls"].filter((n) => all.has(n)));
      ctx.ui.setStatus("plan", "PLAN");
      ctx.ui.notify("Plan mode on: read-only tools", "info");
    },
  });

  pi.on("before_agent_start", async (event) => {
    if (!saved) return;
    return { systemPrompt: `${event.systemPrompt}\n\nPLAN MODE: do not modify files. Produce a numbered plan with files to touch, risks and acceptance criteria.` };
  });
}
```

`bash` is left out on purpose because it can write files. This toggle state is kept in memory only, so it resets on `/reload`.

### Custom compaction summary

```typescript
pi.on("session_before_compact", async (event, ctx) => {
  const summary = await summarise(event.branchEntries, event.customInstructions, event.signal); // your LLM call
  return {
    compaction: {
      summary,
      firstKeptEntryId: event.preparation.firstKeptEntryId,
      tokensBefore: event.preparation.tokensBefore,
    },
  };
});
```

Tell the summariser to keep: the goal, decisions and why they were made, files touched, open todos, and approaches that failed.

### Inject per-turn context

```typescript
pi.on("before_agent_start", async (event) => ({
  message: { customType: "git-state", content: await gitSummary(), display: false },
}));
```

`message` is persisted and sent to the LLM. To change context for a single call without persisting anything, return `{ messages }` from `context` instead.

### Notify when the agent is done

```typescript
pi.on("agent_settled", async (event, ctx) => {
  if (ctx.hasUI) ctx.ui.notify(event.aborted ? "Agent aborted" : "Agent finished", "info");
});
```

Use `agent_settled`, not `agent_end`; `agent_end` is not final. To make the agent keep going (e.g. tests still failing), use `agent_before_settle` and return `{ continue: true }`. VERIFY the exact shape of `continue` before relying on it.

### Tool that triggers a reload

```typescript
let reloadRequested = false;

pi.registerCommand("reload-runtime", {
  description: "Reload extensions and resources",
  handler: async (_args, ctx) => { await ctx.reload(); return; },
});

pi.registerTool({
  name: "reload_runtime",
  label: "Reload Runtime",
  description: "Reload extensions, skills, prompts and themes after the current run",
  parameters: Type.Object({}),
  async execute() {
    reloadRequested = true;
    return { content: [{ type: "text", text: "Reload queued for when the agent is idle." }], details: undefined };
  },
});

pi.on("agent_settled", async () => {
  if (!reloadRequested) return;
  reloadRequested = false;
  pi.sendUserMessage("/reload-runtime", { expandPromptTemplates: true });
});
```

### Register an MCP server

```typescript
pi.on("session_start", async () => {
  pi.registerMcpServer("jira", { url: "https://mcp.example.com/jira", exposure: "deferred" });
});
```

`deferred` keeps the server's tools out of context until the model finds them with `tool_search`. Registrations are not saved, so register on every load. For static servers, an `mcp.json` entry is simpler.

### Call another tool from a tool

```typescript
const r = await ctx.executeTool("read", { path: "package.json" }, { signal }); // VERIFY: read input field name
if (r.isError) throw new Error("could not read package.json");
```

`executeTool` never rejects on tool failure. Check `isError`.
