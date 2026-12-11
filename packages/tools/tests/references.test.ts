import { describe, expect, it } from 'vite-plus/test';
import { formatReferences } from '../src/references/format.ts';

describe('formatReferences', () => {
  it('lists counts first, then references grouped by file with marks', () => {
    const text = formatReferences(
      '/p',
      {
        symbol: 'total',
        searched: 'typescript language server, workspace .',
        definitions: [
          {
            file: '/p/src/cart.ts',
            line: 1,
            column: 17,
            text: '',
            kind: 'function',
          },
        ],
        references: [
          {
            file: '/p/src/cart.ts',
            line: 1,
            column: 17,
            text: 'export function total() {',
            write: true,
            definition: true,
            import: false,
          },
          {
            file: '/p/src/checkout.ts',
            line: 1,
            column: 10,
            text: "import { total } from './cart.ts';",
            write: false,
            definition: false,
            import: true,
          },
          {
            file: '/p/src/checkout.ts',
            line: 4,
            column: 3,
            text: 'total();',
            write: false,
            definition: false,
            import: false,
          },
        ],
      },
      2,
    );
    expect(text.split('\n')).toEqual([
      'references: total (function defined at src/cart.ts:1): 3 references in 2 files (searched typescript language server, workspace .)',
      'src/cart.ts',
      '  L1:17 [definition] export function total() {',
      'src/checkout.ts',
      "  L1:10 [import] import { total } from './cart.ts';",
      '[truncated: showing 2 of 3 references]',
    ]);
  });
});
