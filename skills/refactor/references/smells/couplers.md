# Couplers

## Feature Envy

Show which private concerns of another component drive the behaviour and why changes to that component would affect it. An intentional policy or orchestration boundary may need information from several components to do its own job.

## Inappropriate Intimacy

Trace where components rely on one another’s internals or implicit invariants. Check whether the apparent boundary is an implementation detail inside an intentionally cohesive owner.

## Message Chains

Show which callers would break if an intermediate object’s internal structure changed. A fluent API may explicitly support the chain as part of its public interface.

## Middle Man

Show what extra hop callers must trace and check what the delegate owns. A facade, proxy, adapter, or compatibility entry point can provide a useful contract even if it mostly delegates.
