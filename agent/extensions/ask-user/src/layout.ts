import { currentQuestion, firstUnanswered, isEditing } from './state.ts';
import type { DialogState } from './state.ts';
import type { Question } from './types.ts';

export type Styles = {
  readonly accent: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly ok: (text: string) => string;
};

function identity(text: string): string {
  return text;
}

export const PLAIN_STYLES: Styles = { accent: identity, dim: identity, ok: identity };

const MIN_WIDTH = 10;
const CHIP_CHROME = 4;
const CONTINUATION = '    ';
const DESCRIPTION_INDENT = '      ';

type Prefix = { readonly first: string; readonly rest: string };
type Chip = { readonly plain: string; readonly styled: string };
type Layout = {
  readonly state: DialogState;
  readonly question: Question;
  readonly width: number;
  readonly styles: Styles;
};

function splitWord(word: string, size: number): string[] {
  const count = Math.ceil(word.length / size);
  return Array.from({ length: count }, (_, at) => word.slice(at * size, (at + 1) * size));
}

function wrapParagraph(paragraph: string, size: number): string[] {
  const words = paragraph
    .split(' ')
    .filter((word) => word !== '')
    .flatMap((word) => splitWord(word, size));
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= size) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines.length === 0 ? [''] : lines;
}

/** Wraps on spaces; a word longer than `width` is split. No line is wider than `width`. */
export function wrapText(text: string, width: number): string[] {
  const size = Math.max(width, 1);
  return text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, size));
}

function indent(text: string, width: number, prefix: Prefix): string[] {
  const room = width - Math.max(prefix.first.length, prefix.rest.length);
  return wrapText(text, room).map((line, at) => (at === 0 ? prefix.first : prefix.rest) + line);
}

function paintChip(state: DialogState, at: number, styles: Styles): (text: string) => string {
  if (at === state.index) {
    return styles.accent;
  }
  return state.answered[at] === true ? styles.ok : styles.dim;
}

function chipsOf(state: DialogState, width: number, styles: Styles): Chip[] {
  const headers = [...state.questions.map((question) => question.header), 'Review'];
  return headers.map((header, at) => {
    const done = state.answered[at] === true;
    const plain = `[${header.slice(0, width - CHIP_CHROME)}${done ? ' ✓' : ''}]`;
    return { plain, styled: paintChip(state, at, styles)(plain) };
  });
}

function chipRows(state: DialogState, width: number, styles: Styles): string[] {
  const rows: Chip[] = [];
  for (const chip of chipsOf(state, width, styles)) {
    const last = rows.at(-1);
    if (last !== undefined && last.plain.length + 1 + chip.plain.length <= width) {
      rows[rows.length - 1] = {
        plain: `${last.plain} ${chip.plain}`,
        styled: `${last.styled} ${chip.styled}`,
      };
    } else {
      rows.push(chip);
    }
  }
  return rows.map((row) => row.styled);
}

function marker(multi: boolean, on: boolean): string {
  if (multi) {
    return on ? '[x]' : '[ ]';
  }
  return on ? '(•)' : '( )';
}

function rowLines(layout: Layout, at: number, text: string): string[] {
  const here = at === layout.state.cursor;
  const lines = indent(text, layout.width, { first: here ? '> ' : '  ', rest: CONTINUATION });
  return lines.map((line, n) => (here && n === 0 ? layout.styles.accent(line) : line));
}

function optionRow(layout: Layout, at: number, option: Question['options'][number]): string[] {
  const multi = layout.question.multiSelect === true;
  const chosen = layout.state.selected[layout.state.index]?.includes(at) === true;
  const recommended = option.recommended === true ? ' (Recommended)' : '';
  const lines = rowLines(layout, at, `${marker(multi, chosen)} ${option.label}${recommended}`);
  const description = option.description ?? '';
  if (description === '') {
    return lines;
  }
  const prefix = { first: DESCRIPTION_INDENT, rest: DESCRIPTION_INDENT };
  return [
    ...lines,
    ...indent(description, layout.width, prefix).map((line) => layout.styles.dim(line)),
  ];
}

function otherText(state: DialogState): string {
  if (state.input !== undefined) {
    return `Other: ${state.input}_`;
  }
  const other = state.other[state.index] ?? '';
  return other === '' ? 'Other…' : `Other…: ${other}`;
}

function optionLines(layout: Layout): string[] {
  const rows = layout.question.options.flatMap((option, at) => optionRow(layout, at, option));
  if (layout.question.allowOther === false) {
    return rows;
  }
  const filled = (layout.state.other[layout.state.index] ?? '') !== '';
  const mark = marker(layout.question.multiSelect === true, filled);
  const at = layout.question.options.length;
  return [...rows, ...rowLines(layout, at, `${mark} ${otherText(layout.state)}`)];
}

function answerText(state: DialogState, index: number): string {
  const question = state.questions[index];
  if (question === undefined || state.answered[index] !== true) {
    return '(unanswered)';
  }
  const labels = (state.selected[index] ?? []).map((at) => question.options[at]?.label ?? '');
  const other = state.other[index] ?? '';
  return [...labels, ...(other === '' ? [] : [`other: ${other}`])].join(', ');
}

function reviewLines(state: DialogState, width: number, styles: Styles): string[] {
  const title = wrapText('Review your answers', width).map((line) => styles.accent(line));
  const answers = state.questions.flatMap((question, index) =>
    indent(`${question.header}: ${answerText(state, index)}`, width, { first: '', rest: '  ' }),
  );
  const hint =
    firstUnanswered(state) === -1
      ? 'Enter submit · ← back · Esc cancel'
      : 'Enter go to the first unanswered question · ← back · Esc cancel';
  return [...title, '', ...answers, '', ...wrapText(hint, width).map((line) => styles.dim(line))];
}

function questionHint(state: DialogState, question: Question): string {
  if (isEditing(state)) {
    return 'Type your answer · Enter save · Esc back';
  }
  const pick =
    question.multiSelect === true ? 'Space toggle · Enter confirm' : 'Space select · Enter choose';
  return `↑↓ move · ${pick} · ←→ questions · Esc cancel`;
}

/** Lines no wider than `width`; `styles` only adds colour after wrapping. */
export function view(state: DialogState, width: number, styles: Styles = PLAIN_STYLES): string[] {
  const inner = Math.max(width, MIN_WIDTH);
  const head =
    state.context === undefined || state.context === ''
      ? []
      : [...wrapText(state.context, inner), ''];
  const chips = [...chipRows(state, inner, styles), ''];
  const question = currentQuestion(state);
  if (question === undefined) {
    return [...head, ...chips, ...reviewLines(state, inner, styles)];
  }
  const layout: Layout = { state, question, width: inner, styles };
  const hint = wrapText(questionHint(state, question), inner).map((line) => styles.dim(line));
  return [
    ...head,
    ...chips,
    ...wrapText(question.question, inner),
    '',
    ...optionLines(layout),
    '',
    ...hint,
  ];
}
