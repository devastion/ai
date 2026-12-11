# Bloaters

## Long Method or Long Function

Show where the function crosses responsibilities or obscures a decision that a maintainer needs to trace. Keep a linear workflow together when its steps share a purpose and remain easy to follow. Length alone is a reason to inspect.

## Large Class

Identify independent concerns that share state or change the same class for unrelated reasons. A class can be large because it owns one lifecycle or invariant that benefits from staying together.

## Long Parameter List

Find callers that repeatedly pass related values, confuse similar arguments, or can construct invalid combinations. A stable boundary may benefit from keeping independent inputs explicit.

## Data Clumps

Trace values that travel and change together across multiple sites as a recognizable concept. Similar fields may represent different concepts if their meanings, owners, or lifetimes differ.

## Primitive Obsession

Show repeated domain constraints, conversions, parsing, or operations around primitive values. Primitives can be appropriate at a pass-through or serialization boundary when validation has a clear owner.
