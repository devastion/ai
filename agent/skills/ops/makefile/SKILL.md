---
name: makefile
description: Creates and audits self-documenting Makefiles with an auto-generated help target. Use when writing, editing, or reviewing a Makefile, adding make targets, or asking for `make help`.
---

# Makefile

Make every Makefile discoverable: running `make` lists all targets from their `##` comments.

## Defaults

Use this verbatim; do not modify the awk command:

```makefile
.DEFAULT_GOAL := help

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\nUsage:\n  make \033[36m<target>\033[0m\n"} /^[a-zA-Z_-]+:.*?##/ { printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2 } /^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } ' $(MAKEFILE_LIST)
```

Document each target as `target: ## Description`. Use `##@ Section` lines for section headers.

## Workflow

- [ ] 1. Set `.DEFAULT_GOAL := help` and add the `help` target.
- [ ] 2. Add `## Description` to every target.
- [ ] 3. Declare non-file targets in `.PHONY`.
- [ ] 4. Run the validation below.

When auditing, run `python3 scripts/audit-makefile.py <Makefile>` (resolve `scripts/` against this skill's directory). It exits 1 on any FAIL and prints one line per check with line numbers:

- FAIL: no `.DEFAULT_GOAL := help`; no `help` target or no awk `##` pattern; a target with a recipe and no `##`.
- WARN: `help` not using `$(MAKEFILE_LIST)`; recipe-less alias targets without `##`; names the help regex cannot list; targets missing from `.PHONY`.

Add a suggested fix to each FAIL and WARN line. The script parses text only: confirm the result with the validation below.

## Validation

- `make help` lists every target. Fix any target that is missing and run it again.
- `make -n <target>` dry-runs a target without side effects.

## Gotchas

- Recipe lines start with a tab, not spaces.
- Write `$$` for every shell or awk `$` inside a recipe, as in `$$1` and `$$2`.
- Help matches only `^[a-zA-Z_-]+:`; targets with digits, dots or slashes in the name are not listed.
- Without `.PHONY`, a file named like a target stops the target from running.
- Use `$(MAKEFILE_LIST)` instead of a fixed file name so included Makefiles are listed.
- A project that manages its tools declaratively (Nix, Home Manager) installs them that way. Do not add `install` targets that write into the home directory there.

## Pointers

- `assets/install.mk`: copy and adapt when a standalone project must symlink a script into a `bin` directory. Its `install` fails on a regular file, `uninstall` removes only symlinks, and both are idempotent.
