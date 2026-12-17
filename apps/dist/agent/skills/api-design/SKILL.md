---
name: api-design
description: Define or evaluate an interface contract, including invalid states, errors, defaults, idempotency and ownership. Use for API shape decisions, not mapping downstream consumers of a known change.
---

# Design from the caller outward

1. Write one ordinary call and one failing or interrupted call. Name the
   caller's decision after each. Remove knobs without a demonstrated caller.
2. Fill the [contract table](assets/contract.md). Separate absent, null, empty
   and invalid values. Represent mutually exclusive modes explicitly. Validate
   at runtime where inputs are untyped.
3. Define observable ordering, ownership, cancellation and what may already
   have happened on error. Use [retry semantics](references/retries.md) for
   operations with persistent effects.
4. Compare the smallest alternatives against real caller examples. Preserve
   stable behavior or explicitly name the versioning decision. Avoid exposing
   implementation details that would unnecessarily constrain future changes.
5. Return the proposed signature, examples, invariants, rejected alternative
   and remaining decisions. Design is not permission to change consumers.
