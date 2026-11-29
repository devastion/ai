/* oxlint-disable max-lines, complexity, max-statements, max-params, no-continue -- one tokenizer and painter; the painter walks a row character by character, and the theme is a mutable pi type */
// Markdown and fenced-code highlighter for the prompt. Pure: no pi runtime import.

/** Theme tokens used here. They are a subset of pi's `ThemeColor`. */
export type HighlightToken =
  | 'accent'
  | 'mdHeading'
  | 'mdQuote'
  | 'mdListBullet'
  | 'mdCode'
  | 'mdCodeBlock'
  | 'mdCodeBlockBorder'
  | 'mdLink'
  | 'syntaxComment'
  | 'syntaxKeyword'
  | 'syntaxString'
  | 'syntaxNumber';

/** The part of pi's `Theme` used here. */
export type HighlightTheme = {
  fg: (token: HighlightToken, text: string) => string;
  bold: (text: string) => string;
  italic: (text: string) => string;
};

export type Tone =
  | 'heading'
  | 'quote'
  | 'bullet'
  | 'code'
  | 'codeBlock'
  | 'fence'
  | 'link'
  | 'bold'
  | 'italic'
  | 'command'
  | 'comment'
  | 'keyword'
  | 'string'
  | 'number';

export type Span = {
  readonly start: number;
  readonly end: number;
  readonly tone: Tone;
};

const TONE_TOKENS: Readonly<Record<Exclude<Tone, 'bold' | 'italic'>, HighlightToken>> = {
  heading: 'mdHeading',
  quote: 'mdQuote',
  bullet: 'mdListBullet',
  code: 'mdCode',
  codeBlock: 'mdCodeBlock',
  fence: 'mdCodeBlockBorder',
  link: 'mdLink',
  command: 'accent',
  comment: 'syntaxComment',
  keyword: 'syntaxKeyword',
  string: 'syntaxString',
  number: 'syntaxNumber',
};

export function paintTone(theme: HighlightTheme, tone: Tone, text: string): string {
  if (tone === 'bold') {
    return theme.bold(text);
  }
  if (tone === 'italic') {
    return theme.italic(text);
  }
  return theme.fg(TONE_TOKENS[tone], text);
}

type Language = {
  readonly comment?: string;
  readonly keywords: ReadonlySet<string>;
};

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(' '));
}

const JS: Language = {
  comment: '//',
  keywords: words(
    'const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof interface type enum implements public private readonly static void null undefined true false this',
  ),
};
const LANGUAGES: Readonly<Record<string, Language>> = {
  js: JS,
  ts: JS,
  tsx: JS,
  jsx: JS,
  javascript: JS,
  typescript: JS,
  json: { keywords: words('true false null') },
  sh: {
    comment: '#',
    keywords: words(
      'if then else elif fi for while do done case esac in function return export local echo cd set unset',
    ),
  },
  nix: {
    comment: '#',
    keywords: words('let in if then else with inherit rec import assert true false null'),
  },
  python: {
    comment: '#',
    keywords: words(
      'def class return if elif else for while in not and or is import from as with try except finally raise lambda pass break continue yield None True False async await',
    ),
  },
};
const ALIASES: Readonly<Record<string, string>> = {
  bash: 'sh',
  zsh: 'sh',
  shell: 'sh',
  py: 'python',
};

function languageFor(name: string): Language | undefined {
  const key = name.toLowerCase();
  return LANGUAGES[ALIASES[key] ?? key];
}

const FENCE_OPEN = /^\s*(?:```|~~~)\s*(?<lang>[\w+-]*)/u;
const FENCE_CLOSE = /^\s*(?:```|~~~)\s*$/u;

function codeSpans(line: string, lang: Language): Span[] {
  const spans: Span[] = [{ start: 0, end: line.length, tone: 'codeBlock' }];
  const parts = [
    lang.comment === undefined
      ? '(?<comment>(?!))'
      : `(?<comment>${lang.comment.replaceAll(/[/#]/gu, String.raw`\$&`)}.*$)`,
    '(?<string>"(?:\\\\.|[^"\\\\])*(?:"|$)|\'(?:\\\\.|[^\'\\\\])*(?:\'|$)|`(?:\\\\.|[^`\\\\])*(?:`|$))',
    String.raw`(?<number>\b\d[\d._]*\b)`,
    String.raw`(?<word>[A-Za-z_$][\w$-]*)`,
  ];
  for (const m of line.matchAll(new RegExp(parts.join('|'), 'gu'))) {
    const groups = m.groups ?? {};
    const start = m.index;
    const end = start + m[0].length;
    if (groups['comment'] !== undefined && groups['comment'] !== '') {
      spans.push({ start, end, tone: 'comment' });
    } else if (groups['string'] !== undefined && groups['string'] !== '') {
      spans.push({ start, end, tone: 'string' });
    } else if (groups['number'] !== undefined && groups['number'] !== '') {
      spans.push({ start, end, tone: 'number' });
    } else if (groups['word'] !== undefined && lang.keywords.has(m[0])) {
      spans.push({ start, end, tone: 'keyword' });
    }
  }
  return spans;
}

const INLINE: ReadonlyArray<readonly [RegExp, Tone]> = [
  [/\[[^\]]+\]\([^)]*\)/gu, 'link'],
  [/\*\*[^*]+\*\*/gu, 'bold'],
  [/(?<![*\w])\*[^*\s][^*]*\*(?!\*)|(?<![\w_])_[^_\s][^_]*_(?![\w_])/gu, 'italic'],
  [/`[^`]+`/gu, 'code'],
  [/(?<!\\)!\{[^}]*\}/gu, 'command'],
];

function markdownSpans(line: string): Span[] {
  const spans: Span[] = [];
  const heading = /^#{1,6}\s/u.test(line);
  if (heading) {
    spans.push({ start: 0, end: line.length, tone: 'heading' });
  } else if (/^\s*>/u.test(line)) {
    spans.push({ start: 0, end: line.length, tone: 'quote' });
  } else {
    const bullet = /^\s*(?:[-*+]|\d+[.)])\s/u.exec(line);
    if (bullet) {
      spans.push({ start: 0, end: bullet[0].length - 1, tone: 'bullet' });
    }
  }
  for (const [re, tone] of INLINE) {
    if (heading && (tone === 'bold' || tone === 'italic')) {
      continue;
    }
    for (const m of line.matchAll(re)) {
      spans.push({ start: m.index, end: m.index + m[0].length, tone });
    }
  }
  return spans;
}

/** One span list per logical line. Later spans win over earlier ones. Fence state carries over. */
export function highlightSpans(lines: readonly string[]): Span[][] {
  let fence: { lang: Language | undefined } | undefined;
  return lines.map((line) => {
    const whole: Span[] = [{ start: 0, end: line.length, tone: 'fence' }];
    if (fence) {
      if (FENCE_CLOSE.test(line)) {
        fence = undefined;
        return whole;
      }
      return fence.lang
        ? codeSpans(line, fence.lang)
        : [{ start: 0, end: line.length, tone: 'codeBlock' }];
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      fence = { lang: languageFor(open.groups?.['lang'] ?? '') };
      return whole;
    }
    return markdownSpans(line);
  });
}

// APC (cursor marker) and CSI (colour, reverse video) sequences are zero-width. Built from char
// codes so the source holds no control characters.
const ESC = '\u001B';
const BEL = '\u0007';
const SEQUENCE_SOURCE = `${ESC}_[^${BEL}]*${BEL}|${ESC}\\[[0-9;:]*[A-Za-z]`;
const SEQUENCE = new RegExp(SEQUENCE_SOURCE, 'uy');

export function stripSequences(text: string): string {
  return text.replaceAll(new RegExp(SEQUENCE_SOURCE, 'gu'), '');
}

/**
 * Paints one rendered row. `chunk` is the part of the logical line the row shows, starting at
 * column `chunkStart` of that line. The row is returned unchanged unless its visible text is
 * `paddingX` spaces, then `chunk`, then only spaces (the cursor cell and the right padding).
 * Escape sequences stay where they are, outside the coloured groups, so the cursor marker and the
 * reverse-video cursor cell survive and the visible width does not change.
 */
export function paintRow(
  row: string,
  paddingX: number,
  chunkStart: number,
  chunk: string,
  spans: readonly Span[],
  theme: HighlightTheme,
): string {
  const plain = stripSequences(row);
  const end = paddingX + chunk.length;
  if (plain.slice(paddingX, end) !== chunk || plain.slice(end).trim() !== '') {
    return row;
  }

  const tones: Array<Tone | undefined> = Array.from({ length: chunk.length });
  for (const span of spans) {
    const a = Math.max(span.start - chunkStart, 0);
    const b = Math.min(span.end - chunkStart, chunk.length);
    for (let i = a; i < b; i += 1) {
      tones[i] = span.tone;
    }
  }

  let out = '';
  let group = '';
  let groupTone: Tone | undefined;
  function flush(): void {
    out += groupTone !== undefined && group !== '' ? paintTone(theme, groupTone, group) : group;
    group = '';
  }
  let plainIndex = 0;
  let i = 0;
  while (i < row.length) {
    SEQUENCE.lastIndex = i;
    const seq = SEQUENCE.exec(row);
    if (seq) {
      flush();
      out += seq[0];
      i += seq[0].length;
      continue;
    }
    const rel = plainIndex - paddingX;
    const tone = rel >= 0 && rel < chunk.length ? tones[rel] : undefined;
    if (tone !== groupTone) {
      flush();
      groupTone = tone;
    }
    group += row[i];
    plainIndex += 1;
    i += 1;
  }
  flush();
  return out;
}

/** Where a rendered row comes from: columns `start`… of buffer line `line`, text `text`. */
export type RowSlice = {
  readonly line: number;
  readonly start: number;
  readonly text: string;
};

/**
 * Paints every row that has a slice (`undefined` for borders and other rows). May throw; the
 * caller decides what to do then.
 */
export function paintRows(
  rows: readonly string[],
  slices: ReadonlyArray<RowSlice | undefined>,
  buffer: readonly string[],
  paddingX: number,
  theme: HighlightTheme,
): string[] {
  const spans = highlightSpans(buffer);
  return rows.map((row, index) => {
    const slice = slices[index];
    if (!slice) {
      return row;
    }
    return paintRow(row, paddingX, slice.start, slice.text, spans[slice.line] ?? [], theme);
  });
}
