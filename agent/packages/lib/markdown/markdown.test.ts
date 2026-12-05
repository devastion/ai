// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { describe, expect, it } from 'vitest';

import { bold, code, fence, italic } from './inline.ts';
import { checklist, codeblock, doc, item, ol, p, renderMarkdown, section, table, ul } from './markdown.ts';

describe('renderMarkdown', () => {
  it('derives heading levels from nesting and renders frontmatter', () => {
    const out = renderMarkdown(
      doc(
        { name: 'planner', description: 'Plans: things', skip: undefined },
        section(
          'Top',
          p('intro'),
          section('Sub', ul(['a', code('b'), bold('c'), italic('d')]), p('after')),
          section('Sibling'),
        ),
      ),
    );

    expect(out).toBe(
      [
        '---',
        'name: planner',
        'description: "Plans: things"',
        '---',
        '',
        '# Top',
        '',
        'intro',
        '',
        '## Sub',
        '',
        '- a',
        '- `b`',
        '- **c**',
        '- *d*',
        '',
        'after',
        '',
        '## Sibling',
        '',
      ].join('\n'),
    );
  });

  it('omits frontmatter when empty', () => {
    expect(renderMarkdown(doc({}, p('x')))).toBe('x\n');
  });

  it('renders checklists, ordered and nested lists', () => {
    const out = renderMarkdown(
      doc(
        undefined,
        checklist([
          [true, 'done'],
          [false, 'todo'],
        ]),
        ol(['one', item('two\nmore', ul(['inner']))]),
      ),
    );

    expect(out).toBe(['- [x] done', '- [ ] todo', '', '1. one', '2. two', '   more', '   - inner', ''].join('\n'));
  });

  it('grows fences past inner backticks', () => {
    expect(renderMarkdown(doc(undefined, codeblock('a ``` b', 'ts')))).toBe('````ts\na ``` b\n````\n');
    expect(fence('x')).toBe('```\nx\n```');
    expect(code('a`b')).toBe('``a`b``');
    expect(code('`a')).toBe('`` `a ``');
  });

  it('throws past heading level 6', () => {
    let node = section('h7');
    for (let i = 0; i < 6; i += 1) {
      node = section(`h${String(6 - i)}`, node);
    }

    expect(() => renderMarkdown(doc(undefined, node))).toThrow(/max is 6/v);
  });

  it('renders tables with spaced or compact separators', () => {
    const rows = [
      ['a', 'b'],
      ['c', 'd'],
    ];

    expect(renderMarkdown(doc(undefined, table(['X', 'Y'], rows)))).toBe(
      '| X | Y |\n| --- | --- |\n| a | b |\n| c | d |\n',
    );
    expect(renderMarkdown(doc(undefined, table(['X', 'Y'], rows, { compact: true })))).toBe(
      '| X | Y |\n|---|---|\n| a | b |\n| c | d |\n',
    );
  });
});
