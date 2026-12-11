# Object-orientation abusers

## Repeated Switches

Trace the branches over the same decision that would need coordinated updates for a new variant. A single exhaustive branch can centralize variant handling. Branches over the same value may also encode independent decisions.

## Temporary Field

Show which consumers must track implicitly when a field becomes valid or stops being valid. A phase represented in the type or guarded by one owner can make the lifecycle clear.

## Refused Bequest

Cite a base contract and a caller that can observe a subtype rejecting or altering required behaviour. Check whether the base contract permits the variation and callers handle it.

## Alternative Classes with Different Interfaces

Show where callers repeatedly translate between implementations serving the same role. Distinct input, output, or failure contracts can justify keeping the interfaces separate.
