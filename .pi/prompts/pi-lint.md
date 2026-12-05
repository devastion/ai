---
description: Check the harness for resource and extension issues beyond pnpm run check
argument-hint: "[kind: skills|prompts|agents|extensions|all]"
---
<kind>${1:-all}</kind>

If <kind> is not `skills`, `prompts`, `agents`, `extensions` or `all`, show the valid choices and stop. Read the root `AGENTS.md` and the `pi-code-style` skill. Don't modify files until I approve.

1. Run `pnpm run check` from the workspace root and keep its failures.
2. For `skills`, `prompts`, `agents` or `all`, run the `skill-auditor` subagent with that kind as scope, or no kind for `all`. If it is blocked, report the reason; don't treat the audit as passed.
3. For `extensions` or `all`, check the extension checklist in `pi-code-style` and the inter-extension events section of `pi-extension`. Check shared event names, payload validation and preservation of wire semantics. Check unresolved template tokens in concrete resources, not in reusable templates or documentation examples.

Show me: counts per checked kind, then findings (blocking, should-fix, nit), with `path:line` and a concrete fix. Ask "Fix the blocking and should-fix findings?" and stop. On approval, fix only those findings and rerun the affected checks.
