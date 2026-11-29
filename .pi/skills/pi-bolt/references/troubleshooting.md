# Troubleshooting `pi-bolt compile`

| Symptom | Cause and fix |
| --- | --- |
| `... is not compiled in` for one extension | It could not be built (unresolved static `import`/`require`), a function is too big, or it fails as the new build starts. The others are compiled in. It loads from files. To compile it: install what it imports, or fix what it reads. |
| `a function of N bytes of bytecode ... is bigger than maximumAOTCandidateBytecodeSize` | One function over 256 KB: a bundled `dist/`, a CommonJS module, or an embedded table. `pi-bolt compile --exclude <name>` (recorded), or `BUN_JSC_maximumAOTCandidateBytecodeSize=<n> pi-bolt compile` with `<n>` at least the size reported. It can take minutes and tens of GB. `=262144` takes the limit back. |
| `cannot be compiled ahead of time` | The compiler declined a function. Change that function. `BUN_JSC_allowAOTDeclinedFunctions=1` builds anyway, and the function then runs from bytecode only if it uses no outside variables. |
| `Could not resolve "<pkg>"` or another bundler error | The message names the extension and gives the `--exclude <name>` that skips it. Install the dependency where the extension finds it. |
| `import() does not resolve: left to run time` | The extension loads an undeclared package for an optional feature. Nothing to do unless you want that feature: install the package. |
| "changed since it was compiled in, so it was loaded from its files" | Files changed after the compile. Run `pi-bolt compile` again. |
| Tool or command "conflicts" at startup | The extension is also loaded at run time. Remove the run-time copy, or turn the built-in off with `-builtin:<name>`. |
| `ENOENT` for a file next to the source | Embed it with an import attribute (`type: "text"` or `"file"`). |
| `instanceof` fails, registry empty | A second copy of a pi package. Move pi packages to `peerDependencies`. |
| `bun:ffi requires the JIT` | The extension calls native code through `bun:ffi`. Install the JIT build. `pi-bolt doctor` lists such extensions. |
| `TypeError` on `Array.prototype.x = ...` | Pi-Bolt freezes standard objects. Use `BUN_JSC_useImmutableIntrinsics=0` only for a build from a checkout, and fix the dependency. |
| Plugin hot path slow on the JIT-off build | Check `aot-code.md`. As a stopgap, use the JIT build. |
| Compile failed | Read `compile.log` in the work folder beside the installation (`<DIR>.compile.log` with `--out`). The next successful compile removes it. |
| Every `pi-bolt` command fails after a compile (1.0.4 and earlier) | Replace the build folder `pi-bolt-<platform>` with `pi-bolt-<platform>.previous` in `~/.pi-bolt`, or reinstall. 1.0.5 and later are not affected. |
