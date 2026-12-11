# Review checklist

- **Correctness**: the change does what it claims on normal, boundary (empty, one, many, maximal) and failure paths.
- **Regressions**: existing callers, defaults and outputs still behave the same unless the change intends otherwise.
- **Contracts**: exported APIs, config keys, file formats, CLI flags and events stay compatible, or the break is
  intended and documented.
- **Errors**: failures are surfaced or handled at the right level; nothing is silently swallowed; resources are
  released on every path.
- **State and concurrency**: shared mutable state, ordering assumptions, races, retries that repeat side effects.
- **Input at trust boundaries**: validated; deeper security questions go to the security-audit skill.
- **Tests**: changed behaviour is covered; tests assert outcomes, not implementation; no test was weakened to pass.
- **Clarity**: names match what things do; no duplicated knowledge; no abstraction that only one caller uses.
- **Leftovers**: debug output, commented-out code, unused imports, stray files.
