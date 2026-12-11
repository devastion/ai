# Ownership and delegation

## Move Function

Move a rule to the module or type that owns the data or decision. Trace its receiver, private access, and imports; introduce it at the destination and forward from the original entry point while callers migrate. Check for dependency cycles, initialization changes, and supported callers that still need the old path.

## Move Field

Move state to the owner that governs it. Route reads and writes through a consistent access point, then move the backing value and forward from any supported old access path. Avoid two independently writable copies. Check initialization, existing values, serialization, and identity or lifetime.

## Extract Class

Give a cohesive responsibility and its state a separate owner. Construct the new component at the same lifecycle point and move related state and operations behind delegation from the original API. Check public construction, state transitions, and whether state stays shared or per instance as before.

## Inline Class

Fold a class into an existing owner when it has no meaningful independent responsibility. Move its state and behaviour first and keep a compatibility path until supported callers can move. Check construction, lifecycle, substitution, and type identity before removing the class.

## Hide Delegate

Add an operation on the owner when callers reach through it for a collaborator operation. Forward with the same arguments, result, and failure behaviour, then migrate callers. Check collaborator selection and call count. Keep direct collaborator access if callers legitimately depend on its identity or independent lifecycle.

## Remove Middle Man

Let callers reach the actual owner when forwarding adds no distinct responsibility. Verify what the wrapper does before migrating callers, including access checks, error translation, instrumentation, and lifecycle. Keep the wrapper if it still provides a supported boundary or policy.
