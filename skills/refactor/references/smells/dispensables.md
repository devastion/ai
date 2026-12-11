# Dispensables

## Comments Masking Complexity

Show where a comment has to reconstruct confusing control flow or repeats facts likely to drift. Keep explanations of intent, invariants, compatibility, and operational constraints that the code cannot express on its own.

## Duplicate Code

Identify the policy multiple sites encode and why they need to stay consistent. Textual similarity alone does not justify sharing code when the policies can change independently.

## Lazy Class or Lazy Element

Describe the extra tracing or maintenance work the element creates and check what role it serves. Even a small abstraction can enforce a contract, contain a dependency, or preserve compatibility.

## Data Class

Trace callers that duplicate or bypass invariants governing a domain object’s state. Transport records, query results, and immutable values can have a clear role without owning domain behaviour.

## Dead Code

Show that the symbol or path is unreachable or obsolete from supported entry points. Check dynamic registration, configuration, extension hooks, and known external consumers before recommending removal. No static references is insufficient when consumer reach remains unknown.

## Speculative Generality

Show what an extension point costs today and what hypothetical use it supports. Check for a documented upcoming requirement or a supported extension contract before proposing removal.
