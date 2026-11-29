import { renderFrontmatter } from './frontmatter.ts';
import type { Frontmatter } from './frontmatter.ts';
import { fence } from './inline.ts';

export const MAX_HEADING_LEVEL = 6;

export type ListItem = string | Readonly<{ text: string; children: List }>;
export type List = Readonly<{
  kind: 'list';
  ordered: boolean;
  items: readonly ListItem[];
  checks: readonly boolean[] | undefined;
}>;
export type Paragraph = Readonly<{ kind: 'paragraph'; text: string }>;
export type CodeBlock = Readonly<{ kind: 'codeblock'; body: string; lang: string }>;
export type Table = Readonly<{
  kind: 'table';
  header: readonly string[];
  rows: ReadonlyArray<readonly string[]>;
  compact: boolean;
}>;
export type Section = Readonly<{ kind: 'section'; title: string; children: readonly Block[] }>;
export type Block = Paragraph | List | CodeBlock | Table | Section;

export type Doc = Readonly<{ frontmatter?: Frontmatter; body: readonly Block[] }>;

export function p(text: string): Paragraph {
  return { kind: 'paragraph', text };
}

export function ul(items: readonly ListItem[]): List {
  return { kind: 'list', ordered: false, items, checks: undefined };
}

export function ol(items: readonly ListItem[]): List {
  return { kind: 'list', ordered: true, items, checks: undefined };
}

export function checklist(entries: ReadonlyArray<readonly [boolean, string]>): List {
  return {
    kind: 'list',
    ordered: false,
    items: entries.map(([, text]) => text),
    checks: entries.map(([done]) => done),
  };
}

export function item(text: string, children: List): ListItem {
  return { text, children };
}

export function codeblock(body: string, lang = ''): CodeBlock {
  return { kind: 'codeblock', body, lang };
}

/** Cells are copied as-is. `compact` renders the separator row as `|---|---|` in place of `| --- | --- |`. */
export function table(
  header: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
  options: Readonly<{ compact?: boolean }> = {},
): Table {
  return { kind: 'table', header, rows, compact: options.compact === true };
}

export function section(title: string, ...children: readonly Block[]): Section {
  return { kind: 'section', title, children };
}

export function doc(frontmatter: Frontmatter | undefined, ...body: readonly Block[]): Doc {
  return frontmatter === undefined ? { body } : { frontmatter, body };
}

function indentLines(text: string, pad: string): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 || line === '' ? line : pad + line))
    .join('\n');
}

function renderList(list: List): string {
  return list.items
    .map((entry, i) => {
      const marker = list.ordered ? `${String(i + 1)}.` : '-';
      const check = list.checks === undefined ? '' : `[${list.checks[i] === true ? 'x' : ' '}] `;
      const pad = ' '.repeat(marker.length + 1);
      if (typeof entry === 'string') {
        return `${marker} ${check}${indentLines(entry, pad)}`;
      }
      const nested = indentLines(renderList(entry.children), pad);
      return `${marker} ${check}${indentLines(entry.text, pad)}\n${pad}${nested}`;
    })
    .join('\n');
}

function tableRow(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function renderTable(tbl: Table): string {
  const separator = tbl.compact
    ? `|${tbl.header.map(() => '---').join('|')}|`
    : tableRow(tbl.header.map(() => '---'));
  return [tableRow(tbl.header), separator, ...tbl.rows.map((cells) => tableRow(cells))].join('\n');
}

function renderBlock(block: Block, depth: number): string {
  if (block.kind === 'paragraph') {
    return block.text;
  }
  if (block.kind === 'list') {
    return renderList(block);
  }
  if (block.kind === 'codeblock') {
    return fence(block.body, block.lang);
  }
  if (block.kind === 'table') {
    return renderTable(block);
  }
  if (depth > MAX_HEADING_LEVEL) {
    throw new Error(`Heading "${block.title}" is nested ${String(depth)} deep; max is 6`);
  }
  const heading = `${'#'.repeat(depth)} ${block.title}`;
  return [heading, ...block.children.map((child) => renderBlock(child, depth + 1))].join('\n\n');
}

export function renderMarkdown(document: Doc): string {
  const body = document.body.map((block) => renderBlock(block, 1)).join('\n\n');
  const front = renderFrontmatter(document.frontmatter);
  const joined = front === '' ? body : `${front}\n${body}`;
  return `${joined.trimEnd()}\n`;
}
