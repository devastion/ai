---
name: typescript-best-practices
description: Apply type-safety conventions when writing or reviewing TypeScript, such as discriminated unions, branded IDs, parsing at boundaries, avoiding unchecked casts and exhaustive switches. Use for .ts and .tsx type design, not runtime performance or cross-service API contracts.
---

# Let the compiler reject bad states

Follow the project's compiler settings, linter and formatter first. These
rules decide between options those tools allow. See the
[patterns](references/patterns.md) for examples.

1. Model variants as discriminated unions with one discriminant name, not
   bags of optional fields that permit contradictory combinations.
2. Treat external data (`JSON.parse`, network, IPC, files, environment, CLI
   arguments, database rows) as `unknown`. Parse it once at the boundary into
   a domain type with the schema library the project already uses, such as
   zod, TypeBox or Valibot, and derive the type from the schema. Do not add a
   dependency for one guard. Past the boundary, trust the type.
3. Brand primitives that must not be interchanged, such as two kinds of ID. A
   brand comes from a verifying guard or parser, never from `as`.
4. Prefer a constructive type when the loose one forces `!`, a cast or an
   unreachable throw at a use site: `[T, ...T[]]` for non-empty, start plus
   duration for a range. Keep `T[]` while every operation on it stays total.
5. Narrow with a discriminant, then `in`, then `typeof` or `instanceof`, then
   a type guard that checks its whole claim. Use `as` only after validation.
   Use `satisfies` to check a literal without widening it.
6. End each switch over a union with a `never` assignment so a new variant
   fails compilation.
7. Derive shapes from the type or generated schema that owns them with
   `Pick`, `Omit`, `Parameters`, `ReturnType`, `Awaited` and `typeof` before
   declaring a parallel interface.
8. Pass an options object when two arguments share a type and could be
   swapped, except on hot paths.

When removing an existing `as`, find why inference failed: a missing
discriminant, an over-wide source type, an unparsed boundary or a fact the
type system cannot express, which calls for a brand or `satisfies`. Report
any remaining cast with the reason it is safe.
