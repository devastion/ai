# Other smells and state

## Incomplete Library Class

Show several callers compensating for the same missing dependency operation. A local workaround or a supported extension mechanism may already address the gap at the right boundary.

## Global Data

Trace writes from distant code and identify a reader that depends on hidden ordering or initialization. Instance count alone does not establish a smell. Immutable shared configuration with explicit initialization can be appropriate.

## Mutable Data

Trace a write that can invalidate another caller’s or owner’s assumption. Check whether a clear owner, lifetime, or transaction contains the mutation and protects that assumption.
