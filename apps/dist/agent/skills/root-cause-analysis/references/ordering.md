# Intermittent failures

Use one operation or request ID to reconstruct the failing sequence. Compare it
with a successful sequence, keeping retries and concurrent operations separate.

- Record the producer, state owner, generation or version, and completion event.
  Distinguish enqueue, start, commit and notification. Log order across hosts
  is not proof of ordering; prefer causal links over wall clocks.
- Ask what invalidates outstanding work: cancellation, replacement, shutdown,
  timeout or a change in ownership. Find where the result becomes visible and
  whether validity is checked there, not just before starting the operation.
- For duplicate effects, distinguish duplicate delivery from duplicate handling.
  Check whether a timeout can follow a successful commit.
- To distinguish a stale completion from a bad input, hold the old completion,
  let the new operation finish, then release the old one. Prefer existing fake
  clocks, barriers or controlled callbacks to sleeps. Propose this sequence if
  execution is not authorized.
