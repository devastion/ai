# The dense register

## Frames

| Frame                 | English                                                                         | Compressed                                   |
| --------------------- | ------------------------------------------------------------------------------- | -------------------------------------------- |
| definition            | "The `name` field is the stable launch identifier."                             | `name: stable launch id.`                    |
| obligation            | "You must call open before you can run code."                                   | `MUST open before run.`                      |
| default               | "If no value is given, the timeout defaults to 30 seconds."                     | `Default 30s.`                               |
| condition→consequence | "Because navigation re-renders the page, refs become stale, so snapshot again." | `Navigation invalidates refs → re-snapshot.` |
| enumeration           | "The action may be open, close, or run."                                        | `action: open, close, run.`                  |
| exclusion             | "any triple that is neither (1,1,1) nor (1,1,2)"                                | `triple ≠ (1,1,1),(1,1,2)`                   |
| verdict               | "Claim A is true, and claim B is false as stated."                              | `A true; B false as stated.`                 |
| precondition          | "This requires that the branch has already been checked out."                   | `Requires prior checkout.`                   |

Constructions behind them:

- Verbless assertion: `X required`, `X unsupported`; the predicate carries the claim.
- Label frame: `X: value` for "X is / means / consists of". One colon per line, never nested.
- Subject elision: name the subject once, then chain predicates: `Integer since …; positive since …; unique.`
- Asyndeton: parallel items without a conjunction: `articles, copulas, expletives`.
- Scope line: one line retypes what follows: `Times in ms.`
- Lazy specification: state only enough to decide, and name the bound somewhere the reader sees it.

## Operators

| Glyph | Replaces                          |
| ----- | --------------------------------- |
| `:`   | is, means, the following          |
| `→`   | yields, becomes, results in       |
| `⇒`   | therefore                         |
| `;`   | then, next step on the same topic |
| `≠`   | neither … nor, over a list        |
| `>`   | takes precedence over             |
| `\|`  | alternatives within an enum       |

- A glyph saves tokens only when it replaces a multi-word phrase; one word for one glyph saves nothing and costs
  clarity.
- Where a glyph has a second reading in its slot (`/` as a path, `—` as a dash, `,` as a list comma), write the word.
- Never invent a private glyph: its legend costs more than it saves.

What to delete, what never to delete and what to strip from shipped text: [deletions](register-delete.md).
A before and after: [the worked example](register-example.md).
