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

## Delete

- Always: articles; copulas; expletive "there"/"it"; complementizer "that"; intensifiers; filler ("in order to" → to,
  "due to the fact that" → because, "it is important to note that" → nothing); politeness; hedged framing ("you may
  want to consider").
- Unless they carry meaning: auxiliaries, pronouns with an obvious referent, prepositions, conjunctions in obvious
  lists, adverbs the verb implies.

## Never delete

- Normative words: `MUST`, `NEVER`, `SHOULD`, `MAY`.
- Negation and exceptions: not, no, never, without, none, except, unless.
- Numbers, units, bounds and quantifiers: "at least 5", "max 1 MiB", "1-indexed".
- Conditions and causes: if, unless, because, since, so.
- Real hedges: "usually", "approximately"; dropping one asserts a certainty the source did not have.
- Exact strings: identifiers, flags, paths, regular expressions, format literals, error text.
- Examples that show a shape: compressing an example destroys what it shows.
- Prepositions that flip meaning: "read from X" is not "read to X".
- Failure conditions and warnings about silent failure.
- Scar tissue: a line that looks redundant because it already prevents a past mistake. Check `git blame` before cutting
  it.

## Strip from shipped text

- References to things outside the text ("A", "the equation above"): name the thing.
- Scratchpad words: "Hmm", "Actually", "Wait", "just".
- A wrong value left beside its fix, and an abandoned approach left beside the chosen one.
- `...` and `?` as shorthand for omitted or unsure.
- Nested colons.
- Instructions mixed into content without a heading, tag or `MUST` line marking them.
- The same rule stated twice: keep one canonical line where it is needed.

## Worked example

Source (63 tokens): "The `timeout` parameter controls how long the tool will wait for the process to become ready. If you do
not provide a value, it defaults to 30 seconds. Note that if you have specified both a log pattern and a port, then
both of these conditions must be satisfied before the process is considered ready."

Compressed (20 tokens): `Readiness timeout: default 30s. Log pattern + port both supplied ⇒ BOTH must pass.`

Over-compressed: `timeout 30 log+port both`. It loses the unit, that 30 is a default, the obligation, and what "both"
refers to.
