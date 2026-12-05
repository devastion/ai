import { describe, expect, it } from 'vitest';

import { labelFences, scanFences } from '../src/fences.ts';

function label(n: number): string {
  return `*[${n} · /code ${n}]*`;
}

describe('scanFences', () => {
  it('reads language and code of a closed fence', () => {
    expect(scanFences('```ts\nx\n```')).toStrictEqual([{ lang: 'ts', code: 'x', line: 0, indent: 0 }]);
  });

  it('lowercases the first word of the info string', () => {
    expect(scanFences('```TS title=a\nx\n```')[0]?.lang).toBe('ts');
  });

  it('keeps a shorter tilde run inside a longer tilde fence as content', () => {
    expect(scanFences('~~~~\n~~~\ny\n~~~~')[0]?.code).toBe('~~~\ny');
  });

  it('does not close a backtick fence with tildes', () => {
    expect(scanFences('```\n~~~\n```')[0]?.code).toBe('~~~');
  });

  it('runs an unclosed fence to the end', () => {
    expect(scanFences('text\n```js\na\nb')).toStrictEqual([{ lang: 'js', code: 'a\nb', line: 1, indent: 0 }]);
  });

  it('removes up to the opener indent from content lines', () => {
    expect(scanFences('  ```\n    x\n y\n  ```')[0]).toStrictEqual({ lang: '', code: '  x\ny', line: 0, indent: 2 });
  });

  it('ignores 4-space indented code', () => {
    expect(scanFences('    ```\n    x\n    ```')).toStrictEqual([]);
  });

  it('rejects a backtick fence whose info string has a backtick', () => {
    expect(scanFences('``` a`b\nx')).toStrictEqual([]);
  });

  it('normalises CRLF', () => {
    expect(scanFences('```ts\r\na\r\nb\r\n```')[0]?.code).toBe('a\nb');
  });

  it('does not close on a line with an info string', () => {
    expect(scanFences('```\na\n```ts\nb\n```')[0]?.code).toBe('a\n```ts\nb');
  });

  it('accepts a closer with trailing spaces and a longer run', () => {
    expect(scanFences('```\na\n`````  ')[0]?.code).toBe('a');
  });

  it('finds fences in blockquotes and list continuations', () => {
    const found = scanFences('> ```py\n> a\n> ```\n\n- item\n  ```sh\n  b\n  ```');

    expect(found.map((fence) => [fence.lang, fence.code])).toStrictEqual([
      ['py', 'a'],
      ['sh', 'b'],
    ]);
  });

  it('finds several fences in order', () => {
    expect(scanFences('```a\n1\n```\ntext\n```b\n2\n```').map((fence) => fence.lang)).toStrictEqual(['a', 'b']);
  });
});

describe('labelFences', () => {
  it('numbers each block from the first number', () => {
    expect(labelFences('```a\n1\n```\n\n```b\n2\n```', 4, label)).toBe(
      '*[4 · /code 4]*\n```a\n1\n```\n\n*[5 · /code 5]*\n```b\n2\n```',
    );
  });

  it('indents the label like the fence', () => {
    expect(labelFences('  ```\n  x\n  ```', 1, label)).toBe('  *[1 · /code 1]*\n  ```\n  x\n  ```');
  });

  it('keeps the quote marker', () => {
    expect(labelFences('> ```\n> x\n> ```', 1, label).split('\n')[0]).toBe('> *[1 · /code 1]*');
  });

  it('never labels inside a fence', () => {
    expect(labelFences('````\n```\nx\n```\n````', 1, label).match(/\/code/gv)).toHaveLength(1);
  });

  it('preserves CRLF line endings', () => {
    expect(labelFences('```\r\nx\r\n```', 1, label)).toBe('*[1 · /code 1]*\r\n```\r\nx\r\n```');
  });

  it('separates the label from a preceding paragraph line', () => {
    expect(labelFences('intro\n```\nx\n```', 1, label)).toBe('intro\n\n*[1 · /code 1]*\n```\nx\n```');
  });

  it('returns text without fences unchanged', () => {
    expect(labelFences('plain', 1, label)).toBe('plain');
  });
});
