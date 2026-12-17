# Retry semantics

Distinguish rejected before acceptance, accepted but unfinished, committed and
unknown after disconnect. A timeout does not undo a commit. Provide a lookup or
stable idempotency key before recommending retry of non-repeatable effects.

Define key scope, expiry, concurrent duplicate handling and the response to
reuse with different input. Keep the stored outcome and effect consistent.
State whether cancellation is a request, a guarantee or a compensating action.
