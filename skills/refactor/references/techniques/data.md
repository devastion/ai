# Data and encapsulation

## Encapsulate Variable

Introduce one access point when multiple readers or writers need coordinated access. Route callers through it before moving the backing state or imposing new rules. Check defaults, initialization order, shared access, and read and write behaviour.

## Encapsulate Collection

Introduce owner operations for existing collection mutations and migrate supported writers. Trace who keeps a reference and whether readers need a live view, a snapshot, or stable identity. Check order, aliasing, and write visibility before changing what access returns. If callers rely on direct mutation, migrate them before restricting it.

## Replace Primitive with Object

Introduce a domain value when units, validation, or operations recur. Convert at an explicit boundary and keep supported inputs and persisted or wire representations stable. Check existing values, including legacy or absent data, through parse and serialize round trips and compare equality and errors. Treat stricter validation or a format change as separate behaviour.

## Replace Derived Variable with Query

Compute a value from authoritative state if the stored copy only caches that result. Compare the query with the original updates across state transitions, then switch reads before removing the old writes. Check rounding, cost, freshness, and consistency under concurrent reads. Keep stored state if it captures an intentional historical snapshot.
