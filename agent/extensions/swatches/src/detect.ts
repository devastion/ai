export type Rgb = readonly [number, number, number];

export type ColorMatch = {
  readonly start: number;
  readonly end: number;
  readonly rgb: Rgb;
};

// Before: not a word char, `#`, `&` or `/` (keeps `/#abc`, `&#123;`, `##`), and not the target of a
// Markdown link `](#abc)`, where an escape code would break the URL. After: not a word char or `-`.
// Single pass with fixed-width alternatives, so it is linear in the text length.
const HEX_COLOR = /(?<![\w#&/])(?<!\]\()#(?<digits>[\da-f]{3}|[\da-f]{6}|[\da-f]{8})(?![\w-])/giu;

const HEX_LETTER = /[a-f]/iu;
const RADIX = 16;
const SHORT_LENGTH = 3;
const PAIR = 2;
const GREEN = 2;
const BLUE = 4;

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(index, index + PAIR), RADIX);
}

function toRgb(digits: string): Rgb {
  const full =
    digits.length === SHORT_LENGTH ? Array.from(digits, (digit) => digit + digit).join('') : digits;
  return [channel(full, 0), channel(full, GREEN), channel(full, BLUE)];
}

// `#123` is an issue number; `#111` and `#fff` are colours.
function isColor(digits: string): boolean {
  return digits.length !== SHORT_LENGTH || HEX_LETTER.test(digits) || new Set(digits).size === 1;
}

/** Finds `#RGB`, `#RRGGBB` and `#RRGGBBAA` colours. The alpha digits are ignored for `rgb`. */
export function findColors(text: string): ColorMatch[] {
  const matches: ColorMatch[] = [];
  for (const match of text.matchAll(HEX_COLOR)) {
    const digits = match.groups?.['digits'] ?? '';
    if (isColor(digits)) {
      matches.push({ start: match.index, end: match.index + match[0].length, rgb: toRgb(digits) });
    }
  }
  return matches;
}
