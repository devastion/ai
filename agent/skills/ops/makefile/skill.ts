import { checklist, code, codeblock, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const HELP_TARGET = `.DEFAULT_GOAL := help

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\\nUsage:\\n  make \\033[36m<target>\\033[0m\\n"} /^[a-zA-Z_-]+:.*?##/ { printf "  \\033[36m%-15s\\033[0m %s\\n", $$1, $$2 } /^##@/ { printf "\\n\\033[1m%s\\033[0m\\n", substr($$0, 5) } ' $(MAKEFILE_LIST)`;

export const makefile: Doc = skillDoc({
  name: 'makefile',
  description:
    'Creates and audits self-documenting Makefiles with an auto-generated help target. Use when writing, editing, or reviewing a Makefile, adding make targets, or asking for `make help`.',
  title: 'Makefile',
  intro: [
    p(
      `Make every Makefile discoverable: running ${code('make')} lists all targets from their ${code('##')} comments.`,
    ),
  ],
  defaults: [
    p('Use this verbatim; do not modify the awk command:'),
    codeblock(HELP_TARGET, 'makefile'),
    p(
      `Document each target as ${code('target: ## Description')}. Use ${code('##@ Section')} lines for section headers.`,
    ),
  ],
  workflow: [
    checklist([
      [false, `1. Set ${code('.DEFAULT_GOAL := help')} and add the ${code('help')} target.`],
      [false, `2. Add ${code('## Description')} to every target.`],
      [false, `3. Declare non-file targets in ${code('.PHONY')}.`],
      [false, '4. Run the validation below.'],
    ]),
    p(
      `When auditing, run ${code('python3 scripts/audit-makefile.py [Makefile]')} (resolve ${code('scripts/')} against this skill's directory). It defaults to ${code('Makefile')}, exits 1 on any FAIL and 2 on usage or read error, and prints check results with line numbers where applicable:`,
    ),
    ul([
      `FAIL: no ${code('.DEFAULT_GOAL := help')}; no ${code('help')} target or no awk ${code('##')} pattern; a target with a recipe and no ${code('##')}.`,
      `WARN: ${code('help')} not using ${code('$(MAKEFILE_LIST)')}; recipe-less alias targets without ${code('##')}; names the help regex cannot list; targets missing from ${code('.PHONY')}.`,
    ]),
    p(
      'Add a suggested fix to each FAIL and WARN line. The script parses text only: confirm the result with the validation below.',
    ),
  ],
  validation: [
    ul([
      `${code('make help')} lists every target. Fix any target that is missing and run it again.`,
      `${code('make -n <target>')} dry-runs a target without side effects.`,
    ]),
  ],
  gotchas: [
    ul([
      'Recipe lines start with a tab, not spaces.',
      `Write ${code('$$')} for every shell or awk ${code('$')} inside a recipe, as in ${code('$$1')} and ${code('$$2')}.`,
      `Help matches only ${code('^[a-zA-Z_-]+:')}; targets with digits, dots or slashes in the name are not listed.`,
      `Without ${code('.PHONY')}, a file named like a target stops the target from running.`,
      `Use ${code('$(MAKEFILE_LIST)')} instead of a fixed file name so included Makefiles are listed.`,
      `A project that manages its tools declaratively (Nix, Home Manager) installs them that way. Do not add ${code('install')} targets that write into the home directory there.`,
    ]),
  ],
  pointers: [
    ul([
      `${code('assets/install.mk')}: copy and adapt when a standalone project must symlink a script into a ${code('bin')} directory. Its ${code('install')} fails on a regular file, ${code('uninstall')} removes only symlinks, and both are idempotent.`,
    ]),
  ],
});
