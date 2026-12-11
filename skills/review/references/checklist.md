# Review checklist

- **Correctness**: the change does what it claims on normal, boundary (empty, one, many, maximal) and failure paths.
- **Regressions**: existing callers, defaults and outputs still behave the same unless the change intends otherwise.
- **Contracts**: exported APIs, config keys, file formats, CLI flags and events stay compatible, or the break is
  intended and documented.
- **Crossing boundaries**: for every type, variant or value the change sends across a function or module boundary,
  read where the receiving side dispatches it (switch, router, filter, handler registry, loop) and confirm a branch
  or an existing catch-all handles it. That point is often outside the diff; a silent drop there is a finding.
- **Errors**: failures are surfaced or handled at the right level; nothing is silently swallowed; resources are
  released on every path.
- **State and concurrency**: shared mutable state, ordering assumptions, races, retries that repeat side effects.
- **Input at trust boundaries**: validated; deeper security questions go to the security-audit skill.
- **Tests**: changed behaviour is covered; tests assert outcomes, not implementation; no test was weakened to pass.
- **Clarity**: names match what things do; no duplicated knowledge; no abstraction that only one caller uses.
- **Leftovers**: debug output, commented-out code, unused imports, stray files.

## Reporting bar

Report a finding only when all of these hold:

- **Provable impact**: you can name the code path it affects; no speculation.
- **Actionable**: it has a discrete fix, not "consider improving X".
- **Unintentional**: it is clearly not a deliberate design choice.
- **Introduced by the change**: leave pre-existing problems out.
- **No unstated assumptions**: it does not depend on guesses about the codebase or the author's intent.
- **Proportionate**: the fix asks for no more rigour than the rest of the codebase shows.

## Priorities

- **P0 (blocking)**: the change should not merge; it breaks for every input (data corruption, an auth bypass).
- **P1 (should fix)**: a real problem that is not fatal (a race under load).
- **P2 (nit)**: an edge case handled badly; fix eventually.
- **P3 (nit)**: correct but could be better.

The reporting bar, the boundary check and the priorities are adapted from oh-my-pi's
[reviewer prompt](https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/prompts/agents/reviewer.md)
(MIT, see [LICENSE](../LICENSE)).
