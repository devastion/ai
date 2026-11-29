# Writing extension code for the AOT compiler

Most extensions already comply. Check these before compiling.

## Compatibility

- **Import pi from its packages, do not bundle a copy.** Host packages are `peerDependencies` (`"*"`).
- **Use static imports.** The bundler follows `import x from "./f.ts"` and `await import("./f.ts")` with a literal path. For a runtime choice, use a table of literal imports: `{ a: () => import("./a.ts"), b: () => import("./b.ts") }[name]()`.
- **Embed files you read next to the source.** `readFile(join(__dirname, "prompt.md"))` works after `pi-bolt compile` (it points `import.meta` at the installed files), but breaks in a manifest-built binary. For both, import: `import text from "./prompt.md" with { type: "text" }` (a string) or `with { type: "file" }` (a path for `fs`, `Bun.file()`, WebAssembly).
- **Native addons (`.node`)** load when required by a literal path.
- **Workers:** start them so they work compiled in and from files; see `docs/PLUGINS.md`, "Compatibility checklist".
- **Keep the factory light.** Register tools, commands and handlers in the factory. Start processes, sockets, watchers and timers in `session_start` or in the command that needs them.
- **State and config:** use `ctx.cwd` and the agent directory (`getAgentDir()`). Do not write next to the extension's source files.
- **Keep module state in the factory**, not at module top level: compiled-in modules load once per process and `/reload` reuses their state.

## Startup cost

- Import only types from `@earendil-works/pi-coding-agent` (`import type`). A value import, even `defineTool`, evaluates pi's whole API at startup (about 18 ms). Value imports from `@earendil-works/pi-ai` (`StringEnum`) and `typebox` are free.
- Top-level code of every module runs at startup. Keep it to declarations.
- Defer expensive set-up (large data, grammars, connections) to first use.

## Size limits

- The compiler refuses one function of more than 256 KB of bytecode. Each extension, with the modules only it imports, is a separate file, so the limit is per extension.
- A bundled `dist/index.js` or an embedded data table usually breaks it. Ship source modules, load data lazily, or exclude the extension.

## Hot code (only where it runs per token, per frame or over large inputs)

- Keep helpers at module level and call them by name. Methods are inlined only when few functions define that name.
- Give objects one shape: create every field in the constructor or literal, in the same order.
- Use regular-expression literals. A `new RegExp(text)` built at run time runs in the interpreter on the JIT-off build. If you need a dynamic pattern, build it once at module level.
- Standard objects are frozen. Overwriting `Array.prototype.map` or `JSON.parse` throws `TypeError`. Adding missing polyfills is fine. `Object.prototype` cannot be extended.
- `eval`, `new Function`, `vm.runInContext` and downloaded code only run interpreted on the JIT-off build. Use the JIT build if they are central.

## Repo notes (`@devastion/ai`)

- Extensions import `@devastion/pi-lib` (a workspace package). `pi-bolt compile` resolves a package from the extension's own `node_modules` chain, so the compile must see a built or installed copy of it. See [nix.md](nix.md).
- Compile after `pnpm run check` passes. A failing typecheck is not an AOT error but wastes the 20 s.
