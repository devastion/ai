import { describe, expect, it } from 'vite-plus/test';
import { isImportLine, locateSymbol } from '../src/references/locate.ts';
import type { DocumentSymbol } from '../src/lsp/protocol.ts';

const TEXT = [
  'const first = total;',
  'class Other {',
  '  total = 1;',
  '}',
  'class Cart {',
  '  total(): number {',
  '    return 1;',
  '  }',
  '}',
].join('\n');

function symbol(
  name: string,
  from: number,
  to: number,
  children: Array<DocumentSymbol> = [],
): DocumentSymbol {
  return {
    name,
    detail: '',
    kind: 6,
    range: {
      start: { line: from, character: 0 },
      end: { line: to, character: 0 },
    },
    children,
  };
}

const SYMBOLS = [
  symbol('Other', 1, 3, [symbol('total', 2, 2)]),
  symbol('Cart', 4, 8, [symbol('total', 5, 7)]),
];

describe('locateSymbol', () => {
  it('prefers the declaration in the symbol tree over the first use', () => {
    expect(locateSymbol(TEXT, 'total', undefined, SYMBOLS)).toEqual({
      position: { line: 2, character: 2 },
    });
  });

  it('falls back to the first use when the file declares no such symbol', () => {
    expect(locateSymbol(TEXT, 'total', undefined, [])).toEqual({
      position: { line: 0, character: 14 },
    });
  });

  it('picks the member inside the named container for a qualified symbol', () => {
    expect(locateSymbol(TEXT, 'Cart.total', undefined, SYMBOLS)).toEqual({
      position: { line: 5, character: 2 },
    });
  });

  it('refuses a qualifier with no such member', () => {
    expect(locateSymbol(TEXT, 'Cart.nope', undefined, SYMBOLS)).toEqual({
      error: 'Cart.nope is not a symbol of the file',
    });
  });

  it('uses the occurrence on the given line, 1-based', () => {
    expect(locateSymbol(TEXT, 'total', 6, SYMBOLS)).toEqual({
      position: { line: 5, character: 2 },
    });
  });

  it('refuses a line without the name and lists the lines that have it', () => {
    expect(locateSymbol(TEXT, 'total', 7, SYMBOLS)).toEqual({
      error: 'total does not appear on line 7; it appears on lines 1, 3, 6',
    });
  });

  it('does not match the name inside a longer identifier', () => {
    expect(locateSymbol('const totals = 1;', 'total', undefined, [])).toEqual({
      error: 'total does not appear in the file as an identifier',
    });
  });
});

describe('isImportLine', () => {
  it('recognises import, from-import and require lines only', () => {
    expect(isImportLine("import { a } from './a.ts';")).toBe(true);
    expect(isImportLine('from os import path')).toBe(true);
    expect(isImportLine("const a = require('a');")).toBe(true);
    expect(isImportLine('const important = 1;')).toBe(false);
  });
});
