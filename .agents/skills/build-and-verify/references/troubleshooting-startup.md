# Troubleshooting: startup and bundled resources

Symptom → cause → fix, continued from `troubleshooting-runtime.md`.

### Interactive startup shows an error

Match: `FAIL interactive startup`

- Cause: something the interactive UI loads at startup failed; print and RPC mode never load it, so only this check sees
  it. `Failed to load theme "<name>"`: the bundled `settings.json` names a theme Pi applies before an extension
  registers it (in `resources_discover`). `the editor never showed`: a dialog (project trust, a
  sign-in, a first-run intro) covers the screen; the detail prints it. The check knows the editor by its footer's
  context figure: Pi's `0%/200k` or the statusline's `ctx … 0%` (`showsFooter` in `scripts/verify-bin.ts`). Pi's footer
  shows only until the statusline replaces it, so a footer change that drops `ctx` makes the check miss a working
  editor; the printed screen then ends in the footer.
- Fix: for a theme, make it resolvable when settings load (not only through `resources_discover`); for a dialog, start
  from settings that answer it (`TUI_SETTINGS` in `tools/harness/src/sandbox.ts`) or a directory that is not a project.
- Theme detail: `InteractiveMode` registers themes again once extensions are bound (`setRegisteredThemes` in
  `dist/modes/interactive/interactive-mode.js`, after `bindExtensions`) but never re-applies the settings theme that
  failed earlier. A `themes` entry in the bundled settings does not help: relative paths resolve against the user's
  config dir, not the binary.

### Bundled skill or prompt template missing

Match: `FAIL bundled resources: all`

- Cause: Pi skips a `SKILL.md` with malformed frontmatter or no description without a warning (an unquoted `: ` in a
  description is the usual one); or the build did not copy the file beside the binary.
- Fix: `vp run check:resources` names the file and the problem. If it passes, check `apps/agents/dist/<name>/skills/`
  and `prompts/` for the file, then `BUNDLED_RESOURCES` in `scripts/build-bin.ts`.

### Prompt template shadowed by an extension command

Match: `FAIL bundled resources: no prompt template`

- Cause: an extension registers a command with a prompt template's name; the command runs instead of the template.
- Fix: rename the template in `prompts/` (or the command, if the template is the established name). Pi's built-in
  commands (`/changelog`, `/compact`, ...) are not checked here: keep template names off them too.
