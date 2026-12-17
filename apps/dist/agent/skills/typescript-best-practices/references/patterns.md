# TypeScript patterns

## Discriminated unions

```ts
// Contradictory states are representable.
type DiffState = { loading: boolean; diff?: GitDiff; error?: string };

// Only valid states exist.
type DiffState =
  | { kind: 'loading' }
  | { kind: 'ready'; diff: GitDiff }
  | { kind: 'error'; error: string };
```

Pick one discriminant name (`kind`, `type` or `tag`) per codebase.

## Parsing at the boundary

Let one schema own validation and derive the type from it. Use the library
the project already depends on.

```ts
import { type Static, Type } from 'typebox';
import { Value } from 'typebox/value';

const User = Type.Object({
  id: Type.String(),
  role: Type.Union([Type.Literal('admin'), Type.Literal('member')]),
});
type User = Static<typeof User>;

function parseUser(input: unknown): User {
  return Value.Parse(User, input);
}
```

With zod the equivalents are `z.object`, `z.infer` and `schema.parse`. Use the
non-throwing variant (`Value.Check`, `safeParse`) when failure is an expected
branch. When the type comes first, annotate the schema with it so a schema
that proves less fails to compile: `const user: z.ZodType<User> = ...`.

## Branded types

```ts
type AccountId = string & { readonly __brand: 'AccountId' };

function isAccountId(input: string): input is AccountId {
  return /^acc_[a-z0-9]{12}$/.test(input);
}

function parseAccountId(input: string): AccountId {
  if (!isAccountId(input)) throw new Error('Invalid account ID');
  return input;
}
```

Match the `readonly __brand` shape already used in the project.

## Constructive types

```ts
type NonEmpty<T> = [T, ...T[]];

function isNonEmpty<T>(items: T[]): items is NonEmpty<T> {
  return items.length > 0;
}

// The non-null assertion disappears once the input cannot be empty.
function newest(sessions: NonEmpty<Session>): Session {
  return sessions[0];
}

// A negative range cannot be written; derive the end when needed.
type TimeRange = { start: Date; durationMs: number };
```

Returning `Session | undefined` is the other total signature. Keep `T[]` when
every operation is total, such as a sum that returns 0 for an empty list.

## Narrowing and guards

```ts
// Without a discriminant, `in` narrows to the variants that have the key.
type Source = { url: string } | { path: string };

function describe(source: Source): string {
  if ('url' in source) return source.url;
  return source.path;
}

// A guard must check its whole claim. This one only checks the discriminant
// because the type already guarantees the rest.
function isCircle(shape: Shape): shape is Extract<Shape, { kind: 'circle' }> {
  return shape.kind === 'circle';
}
```

A guard that checks less than it claims is worse than `as`, because its name
says the value is safe.

## Exhaustiveness

```ts
function area(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return Math.PI * shape.radius ** 2;
    case 'rect':
      return shape.width * shape.height;
    default: {
      const unhandled: never = shape;
      return unhandled;
    }
  }
}
```

In a statement switch, write `void unhandled;` instead of returning it.

## `satisfies` over `as`

```ts
// Hides missing or misspelled properties and widens literals.
const config = { theme: 'dark', cols: 3 } as Config;

// Checks the object and keeps `theme` as the literal 'dark'.
const config = { theme: 'dark', cols: 3 } satisfies Config;
```

## Derived types

```ts
import type { ChecksMessage } from './generated/checks.ts';

function renderChecks(summary: Pick<ChecksMessage, 'totalCount' | 'checks'>) {
  // ...
}
```

A hand-written copy of a generated shape drifts when the schema changes.

## Options objects

```ts
// Swapping the IDs still compiles.
transfer(fromId, toId, amount);

// Each value is named at the call site.
transfer({ from: fromId, to: toId, amount });
```

Skip this on hot paths such as tokenizers, parsers and per-frame rendering.
