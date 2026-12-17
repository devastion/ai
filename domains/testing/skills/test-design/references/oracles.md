# Choosing an oracle

- Fixed contract: assert the exact boundary values and the type of failure.
- Large input space: generate valid cases plus targeted invalid cases. Compare
  with a simpler independent model, not a copy of the implementation.
- Round trips: pair with a known encoded example; two inverse mistakes can cancel.
- Stateful APIs: generate legal command sequences, check invariants after every
  step and shrink the sequence. Assert cleanup after failure as well as success.
- Integration: exercise the installed consumer with isolated configuration.
  A type assertion cannot prove the consumer recognizes a setting.
- Negative effects: await a deterministic completion signal before asserting
  absence. Include a control that would detect the forbidden effect.
