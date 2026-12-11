# Port from pi-skills repos: plan

Decisions (user): overlay shows the session todo list; recommended options everywhere.

- License: PSPDFKit-labs/pi-skills has no license. `ssh` starts from Pi's MIT example; the todo overlay is written from
  behaviour; no PSPDFKit code copied. ferologics skills are MIT: each ships a `LICENSE`.
- `review-triage`: `disable-model-invocation: true`, `templates/triage.md`, `scripts/pr-comments.sh`.
- `deslop`: `references/inventory.md`, `scripts/scope.sh`, `templates/report.md`; `implement` ends by running it.
- `ssh`: `--ssh user@host[:/path]`; read, write, edit, bash and `!` over ssh (BatchMode,
  ConnectTimeout); blocks local-only tools while active.
- Todo overlay: right-side non-capturing panel in `@devastion/ui` (new file, `./overlay` export), used by `todo`;
  `alt+t` toggle, `ctrl+shift+j/k` scroll, `display` option (default `overlay`); hidden under 100 columns.
- `loop`: dropped in favour of `/goal` (`.worktrees/upstream-features`), which covers it.
- Tests (approved): `ssh` target parsing, path mapping and quoting; the todo overlay; routing case `deslop-not-refactor`. Overlay is the default display.

Verification: `vp run check`, `vp test`, `vp run build`, build-and-verify `run.sh`, harness e2e.
