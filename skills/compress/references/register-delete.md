# The dense register: deletions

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
