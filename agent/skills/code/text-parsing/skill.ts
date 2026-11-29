import { code, ol, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const textParsing: Doc = skillDoc({
  name: 'text-parsing',
  description:
    'Writes and debugs regular expressions and text parsers, tested against a case table. Use when the user asks for a regex, pattern, extract or match text, parse a string, fix a pattern that misses or over-matches, or hangs on input.',
  title: 'Text parsing',
  intro: [
    p(
      'Produce a pattern or parser that passes an explicit table of matching and non-matching cases.',
    ),
  ],
  defaults: [
    ul([
      "Use a real parser for structured formats: JSON, HTML/XML, CSV, URLs, dates, paths, query strings. Use the language's standard library parser.",
      'Use regex only for flat, line-oriented or token-level text. Escape hatch: a regex to locate a region, then a parser for its content.',
      'Use the regex flavor of the target language. If unknown, ask which one or state the assumed flavor.',
    ]),
  ],
  workflow: [
    ol([
      'Decide: is the input a structured format? If yes, pick the parser and skip to step 4.',
      `Write the case table before the pattern: columns ${code('input')}, ${code('should match?')}, ${code('expected capture')}. Include empty string, leading/trailing whitespace, multiline input, Unicode, the longest realistic input, and near-misses that must fail.`,
      `Write the simplest pattern. Anchor it (${code('^')}/${code('$')} or ${code(String.raw`\b`)}) unless partial matches are wanted. Name groups; use non-capturing groups elsewhere.`,
      'Run the table in the target language with a throwaway script or test. Fix the pattern, run again.',
      'Report the pattern, the table, and the flavor and flags.',
    ]),
  ],
  validation: [
    p(
      'Do not hand over a pattern until every table row passes in a real run, and the longest input plus an adversarial input finish promptly.',
    ),
  ],
  gotchas: [
    ul([
      `Nested or overlapping quantifiers (${code('(a+)+')}, ${code('(.*)*')}, ${code('(a|aa)+')}) backtrack exponentially on a near-miss. Test with a long almost-matching string. Prefer unambiguous alternatives, possessive/atomic groups, or a linear-time engine where available.`,
      `${code('.*')} is greedy and crosses what you meant to stop at. Use a negated class (${code('[^"]*')}) or a lazy quantifier.`,
      `${code('.')} skips newlines by default; ${code('^')}/${code('$')} match line edges only with the multiline flag. Flags differ per language.`,
      'Escaping differs between regex syntax, string literals, and shell. Double-escape in string literals or use raw strings.',
      `${code(String.raw`\d`)}, ${code(String.raw`\w`)}, ${code(String.raw`\s`)} can match non-ASCII in some flavors and not others. State the character set you intend.`,
      'Validating emails, URLs, or HTML with one regex is a trap. Use a parser or a deliberately loose check.',
      'Never build a pattern from user input without escaping it.',
    ]),
  ],
});
