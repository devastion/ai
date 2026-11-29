import { truncate } from '@devastion/pi-lib';

import type { Diagnostic } from './diagnostic.ts';

export type Block =
  | {
      readonly kind: 'file';
      readonly checker: string;
      readonly file: string;
      readonly diagnostics: readonly Diagnostic[];
      /** The file had errors in this checker's previous run. */
      readonly hadErrors: boolean;
    }
  | {
      readonly kind: 'scope';
      readonly checker: string;
      readonly scope: 'new-elsewhere' | 'all';
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly kind: 'status';
      readonly checker: string;
      readonly status: 'timeout' | 'failed' | 'pending';
      readonly text: string;
    };

export type FormatLimits = {
  readonly maxPerFile: number;
  readonly maxElsewhere: number;
  readonly maxBytes: number;
};

export const DEFAULT_LIMITS: FormatLimits = { maxPerFile: 20, maxElsewhere: 20, maxBytes: 4096 };

const MAX_LINE = 300;

export function formatLine(d: Diagnostic): string {
  const message = d.message.replaceAll(/\s*\r?\n\s*/gu, ' ').trim();
  const code = d.code === '' ? '' : ` ${d.code}`;
  const line = `${d.file}:${d.line}:${d.col} ${d.severity}${code} ${message}`;
  return truncate(line, MAX_LINE);
}

function compare(a: Diagnostic, b: Diagnostic): number {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  return a.line - b.line || a.col - b.col;
}

type Rendered = {
  readonly open: (shown: number) => string;
  readonly total: number;
  readonly lines: readonly string[];
  /** Counts toward the trimming order: B blocks are trimmed first. */
  readonly trimFirst: boolean;
};

type Item = Rendered | string;

function escapeAttr(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

function renderItem(item: Item, shown: number): string {
  if (typeof item === 'string') {
    return item;
  }
  const lines = item.lines.slice(0, shown);
  const hidden = item.total - lines.length;
  const body = hidden > 0 ? [...lines, `… ${hidden} more not shown.`] : lines;
  return `${item.open(lines.length)}\n${body.join('\n')}\n</diagnostics>`;
}

function renderAll(items: readonly Item[], shown: readonly number[]): string {
  return items.map((item, index) => renderItem(item, shown[index] ?? 0)).join('\n');
}

function statusItem(block: Extract<Block, { kind: 'status' }>): string {
  const checker = escapeAttr(block.checker);
  return block.status === 'pending'
    ? `<diagnostics checker="${checker}" status="pending"/>`
    : `<diagnostics checker="${checker}" status="${block.status}">${block.text}</diagnostics>`;
}

function shownAttr(shown: number, total: number): string {
  return shown < total ? ` shown="${shown}"` : '';
}

function fileItem(
  block: Extract<Block, { kind: 'file' }>,
  limits: FormatLimits,
): Rendered | string | undefined {
  const sorted = block.diagnostics.toSorted(compare);
  const head = `<diagnostics checker="${escapeAttr(block.checker)}" file="${escapeAttr(block.file)}"`;
  if (sorted.length === 0) {
    return block.hadErrors ? `${head} count="0">clean</diagnostics>` : undefined;
  }
  return {
    total: sorted.length,
    lines: sorted.slice(0, limits.maxPerFile).map((d) => formatLine(d)),
    trimFirst: false,
    open: (shown) => `${head} count="${sorted.length}"${shownAttr(shown, sorted.length)}>`,
  };
}

function scopeItem(
  block: Extract<Block, { kind: 'scope' }>,
  limits: FormatLimits,
): Rendered | undefined {
  const sorted = block.diagnostics.toSorted(compare);
  if (sorted.length === 0) {
    return undefined;
  }
  const head = `<diagnostics checker="${escapeAttr(block.checker)}" scope="${block.scope}"`;
  return {
    total: sorted.length,
    lines: sorted.slice(0, limits.maxElsewhere).map((d) => formatLine(d)),
    trimFirst: true,
    open: (shown) => `${head} count="${sorted.length}"${shownAttr(shown, sorted.length)}>`,
  };
}

function toItem(block: Block, limits: FormatLimits): Item | undefined {
  if (block.kind === 'status') {
    return statusItem(block);
  }
  return block.kind === 'file' ? fileItem(block, limits) : scopeItem(block, limits);
}

/** The index of the item to drop a line from: scope (B) items first, then file (A) items, last first. */
function trimTarget(items: readonly Item[], shown: readonly number[]): number {
  function lastTrimmable(trimFirst: boolean): number {
    return items.findLastIndex(
      (item, index) =>
        typeof item !== 'string' && item.trimFirst === trimFirst && (shown[index] ?? 0) > 0,
    );
  }
  const scoped = lastTrimmable(true);
  return scoped === -1 ? lastTrimmable(false) : scoped;
}

/**
 * Renders blocks as text, or `''` when there is nothing to say. When the result exceeds
 * `maxBytes`, lines are dropped from scope (B) blocks first, then from file (A) blocks, last block
 * first. Status blocks are never dropped.
 */
export function formatBlocks(
  blocks: readonly Block[],
  limits: FormatLimits = DEFAULT_LIMITS,
): string {
  const items = blocks
    .map((block) => toItem(block, limits))
    .filter((item): item is Item => item !== undefined);
  const shown = items.map((item) => (typeof item === 'string' ? 0 : item.lines.length));
  let text = renderAll(items, shown);
  while (Buffer.byteLength(text) > limits.maxBytes) {
    const index = trimTarget(items, shown);
    if (index === -1) {
      break;
    }
    shown[index] = (shown[index] ?? 0) - 1;
    text = renderAll(items, shown);
  }
  return text;
}
