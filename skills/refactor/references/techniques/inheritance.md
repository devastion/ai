# Inheritance and substitution

## Pull Up Method

Share an implementation at the base when it belongs to the base contract. Compare preconditions and subtype-specific behaviour, move the common implementation, and remove redundant overrides. Check inherited and overridden dispatch through base-typed consumers.

## Push Down Method

Move an operation to descendants when it applies only to them. Identify base-typed consumers and migrate callers to a type that promises the operation before removing it from the base. Verify substitution and keep a compatibility path when the base operation is supported publicly.

## Collapse Hierarchy

Merge adjacent types when neither supplies a meaningful independent contract or behaviour. Consolidate construction and implementation while preserving exposed names where required. Check type identity, dispatch, serialization, and external extension before removing a type.

## Replace Superclass with Delegate

Delegate when a type needs selected behaviour from a base but cannot honor its entire contract. Move the needed behaviour behind a collaborator and forward supported operations. Check initialization, override and dispatch semantics, and callers that depend on subtype identity. Keep a compatible entry point or plan a separately authorized migration if that relationship is public.
