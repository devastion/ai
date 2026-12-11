# Interfaces and calls

## Change Function Declaration

Change a signature when the existing one makes a supported call difficult to express. Inventory callers, add the new form with forwarding from the old declaration when consumers cannot migrate together, then move callers. Check defaults, overload selection, and legacy call shapes before planning retirement.

## Introduce Parameter Object

Group values that form one concept across calls. Define the object around the existing inputs, adapt the old signature, and migrate callers. Check omitted and explicit values, defaults, validation order, and any serialization of the inputs.

## Remove Flag Argument

Expose separate named operations when a flag selects distinct actions. Extract the actions, then delegate from the old dispatcher and migrate constant-flag callers. Keep a dispatcher for consumers that choose at runtime when appropriate. Check every supported value, including omission and fallback behaviour.

## Separate Query from Modifier

Separate observation from mutation when they are independently useful. Extract internal operations while keeping the original entry point and its ordering, return value, and transaction guarantees. Check what the query observes before and after the write, plus error and concurrent behaviour where relevant.

If exposing two calls would lose atomicity, retain the combined operation or decline the split. Exposing a changed guarantee requires separate authorization.

## Parameterize Function

Combine operations that follow the same rule and differ along one clear dimension. Introduce a shared implementation, forward from the original entry points, and compare each supported case. Keep unsupported combinations out of the public interface and keep separate operations when the underlying rules vary independently.
