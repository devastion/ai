# Harden focuses

Two focuses share this file: `types`, `errors`. Use the section that matches the prompt.

## types

Improve type safety in the target.

1. Find unnecessary casts, unchecked assertions and overly permissive types.
2. Remove them. Narrow each type to what the code accepts.
3. Model valid states explicitly, so that an invalid state cannot be built (*Poka-Yoke*).
4. Run the relevant type checks.

Do not silence type errors.

## errors

Improve error handling in the target.

1. Follow the existing error-handling conventions.
2. Handle failures explicitly. Check inputs at trust boundaries (*Defensive Programming according to McConnell*).
3. Preserve useful error context: the cause, the operation and the input identity.
4. Verify the changes with tests for the failure paths.

Do not swallow errors.
Do not expose sensitive data.
