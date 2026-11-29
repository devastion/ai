import type { NumberedBlock } from './numbering.ts';

const LIST_LIMIT = 50;
const COMPLETION_LIMIT = 20;
const PREVIEW_LENGTH = 60;

export type Completion = { value: string; label: string; description?: string };

function lineCount(code: string): number {
  return code === '' ? 0 : code.split('\n').length;
}

function preview(code: string): string {
  const first = code.split('\n').find((line) => line.trim() !== '') ?? '';
  return first.trim().slice(0, PREVIEW_LENGTH);
}

/** `[N] <lang or text>, <L> line(s): <first non-blank line>` */
export function describeBlock(block: NumberedBlock): string {
  const lines = lineCount(block.code);
  return `[${block.number}] ${block.lang === '' ? 'text' : block.lang}, ${lines} ${lines === 1 ? 'line' : 'lines'}: ${preview(block.code)}`;
}

export type Picker = {
  /** Options in display order, newest first. May end with a note that is not a block. */
  readonly options: readonly string[];
  readonly byLabel: ReadonlyMap<string, number>;
};

export function buildPicker(blocks: readonly NumberedBlock[]): Picker {
  const shown = blocks.toReversed().slice(0, LIST_LIMIT);
  const options = shown.map((block) => describeBlock(block));
  const byLabel = new Map(shown.map((block, at) => [options[at] ?? '', block.number]));
  const older = blocks.length - shown.length;
  if (older > 0) {
    options.push(`… ${older} older blocks; use /code N`);
  }
  return { options, byLabel };
}

export function completions(blocks: readonly NumberedBlock[], prefix: string): Completion[] {
  const items: Completion[] = [
    { value: 'last', label: 'last', description: 'Copy the last block' },
    { value: 'list', label: 'list', description: 'Pick a block' },
    ...blocks
      .toReversed()
      .slice(0, COMPLETION_LIMIT)
      .map((block) => ({
        value: String(block.number),
        label: String(block.number),
        description: describeBlock(block),
      })),
  ];
  return items.filter((item) => item.value.startsWith(prefix.trim()));
}
