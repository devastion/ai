# Naming rubric

Score every name from 0 (misleading) to 10 (exact). Use the whole range.

## Dimensions

| Dimension | Weight | Question |
| --- | --- | --- |
| Accuracy | 30% | Does the name match what the code does or holds? A wrong name scores 0 to 2. |
| Intent and clarity | 20% | Does it say why the thing exists, without a comment? |
| Consistency | 20% | Does it follow the language convention and the names around it? |
| Domain vocabulary | 10% | Does it use the terms of the domain and of the repo glossary? |
| Scope fit | 10% | Is the length right for the scope? Short for a loop, descriptive for an export. |
| Searchability | 10% | Can you grep it? No unclear abbreviation, no shadowing, no boolean that reads backwards. |

## Scores

- Name score: sum of dimension score times weight.
- File score: mean of its name scores, weighted by how often each name is used.
- Target score: mean of file scores.
- Bands: 9 to 10 exact, 7 to 8 good, 5 to 6 weak, 0 to 4 misleading.

## Findings

Names scoring 6 or lower become findings, and so does any name that breaks a repo rule. Each finding states:

- the name and `path:line`
- the failed dimension
- evidence: what the code does, and where the name disagrees
- a suggested name
- rename risk: local, cross-file, public API or persisted

## Smells to check

- Mysterious name: you must read the body to know what it is.
- Name says what, not why (`data`, `info`, `temp`, `handleStuff`, `Manager`).
- Same concept with two names, or two concepts with one name.
- Type or encoding in the name (`strName`, `IFoo`) where the language has types.
- Boolean without a predicate form (`flag`, `status`, negated `notReady`).
- Function name hides a side effect (`getX` that writes, `isX` that mutates).
- File name does not match its main export or its content.
