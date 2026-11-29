---
name: text-parsing
description: Writes and debugs regular expressions and text parsers, tested against a case table. Use when the user asks for a regex, pattern, extract or match text, parse a string, fix a pattern that misses or over-matches, or hangs on input.
---

# Text parsing

Produce a pattern or parser that passes an explicit table of matching and non-matching cases.

## Defaults

- Use a real parser for structured formats: JSON, HTML/XML, CSV, URLs, dates, paths, query strings. Use the language's standard library parser.
- Use regex only for flat, line-oriented or token-level text. Escape hatch: a regex to locate a region, then a parser for its content.
- Use the regex flavor of the target language. If unknown, ask which one or state the assumed flavor.

## Workflow

1. Decide: is the input a structured format? If yes, pick the parser and skip to step 4.
2. Write the case table before the pattern: columns `input`, `should match?`, `expected capture`. Include empty string, leading/trailing whitespace, multiline input, Unicode, the longest realistic input, and near-misses that must fail.
3. Write the simplest pattern. Anchor it (`^`/`$` or `\b`) unless partial matches are wanted. Name groups; use non-capturing groups elsewhere.
4. Run the table in the target language with a throwaway script or test. Fix the pattern, run again.
5. Report the pattern, the table, and the flavor and flags.

## Validation

Do not hand over a pattern until every table row passes in a real run, and the longest input plus an adversarial input finish promptly.

## Gotchas

- Nested or overlapping quantifiers (`(a+)+`, `(.*)*`, `(a|aa)+`) backtrack exponentially on a near-miss. Test with a long almost-matching string. Prefer unambiguous alternatives, possessive/atomic groups, or a linear-time engine where available.
- `.*` is greedy and crosses what you meant to stop at. Use a negated class (`[^"]*`) or a lazy quantifier.
- `.` skips newlines by default; `^`/`$` match line edges only with the multiline flag. Flags differ per language.
- Escaping differs between regex syntax, string literals, and shell. Double-escape in string literals or use raw strings.
- `\d`, `\w`, `\s` can match non-ASCII in some flavors and not others. State the character set you intend.
- Validating emails, URLs, or HTML with one regex is a trap. Use a parser or a deliberately loose check.
- Never build a pattern from user input without escaping it.
