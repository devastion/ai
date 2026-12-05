import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseJunitReport, parseXml } from '../src/parse-junit.ts';

function fixture(name: string): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');
}

describe('parseJunitReport', () => {
  it('reads a real node report: counts, decoded names and line from the stack', () => {
    const parsed = parseJunitReport(fixture('node-failures.xml'), '/repo', 'node');

    expect(parsed).toMatchObject({ failed: 2, passed: 1, skipped: 1 });
    expect(parsed?.failures.map(({ file, line, name }) => ({ file, line, name }))).toStrictEqual([
      { file: 'n.test.js', line: 5, name: 'suite <a&b> › fails "quoted"' },
      { file: 'n.test.js', line: 7, name: 'suite <a&b> › throws' },
    ]);
    expect(parsed?.failures[0]?.message).toContain('1 !== 2');
    expect(parsed?.failures[0]?.frames[0]).toBe('n.test.js:5:39');
  });

  it('reads a real node load error as a file-level failure', () => {
    const parsed = parseJunitReport(fixture('node-load-error.xml'), '/repo', 'node');

    expect(parsed).toMatchObject({ failed: 1, passed: 0 });
    expect(parsed?.failures[0]).toMatchObject({ file: 'bad.test.js', loadError: true });
  });

  it('reads a hand-written pytest report: error counts as failed, 0-based line attribute gets +1 (unverified against real pytest)', () => {
    const parsed = parseJunitReport(fixture('pytest-failures.xml'), '/repo', 'pytest');

    expect(parsed).toMatchObject({ failed: 2, passed: 1, skipped: 1 });
    expect(parsed?.failures.map(({ file, line, name }) => ({ file, line, name }))).toStrictEqual([
      { file: 'tests/test_math.py', line: 10, name: 'TestSub › test_sub_fails' },
      { file: 'tests/test_math.py', line: 18, name: 'test_raises' },
    ]);
    expect(parsed?.failures[0]?.message).toBe('assert 2 == 5\n +  where 2 = sub(3, 1)');
    expect(parsed?.failures[0]?.frames).toStrictEqual(['tests/test_math.py:11']);
    expect(parsed?.failures[1]?.frames).toStrictEqual(['tests/conftest.py:6']);
  });

  it('reads a hand-written pytest collection error with the file from its traceback', () => {
    const parsed = parseJunitReport(fixture('pytest-collection-error.xml'), '/repo', 'pytest');

    expect(parsed?.failures[0]).toMatchObject({
      file: 'tests/test_bad.py',
      line: 1,
      loadError: true,
    });
    expect(parsed?.failures[0]?.message).toContain('ModuleNotFoundError');
  });

  it('returns undefined for a report cut off by a kill', () => {
    const text = fixture('node-failures.xml');

    expect(parseJunitReport(text.slice(0, text.length / 2), '/repo', 'node')).toBeUndefined();
    expect(parseJunitReport('', '/repo', 'node')).toBeUndefined();
    expect(parseJunitReport('<html></html>', '/repo', 'node')).toBeUndefined();
  });
});

describe('parseXml', () => {
  it('decodes entities, CDATA and quoted ">" in attributes', () => {
    const root = parseXml('<a x="1 > 0 &amp; &#65;&#x42;"><![CDATA[<raw>]]>t&lt;</a>');

    expect(root?.children[0]?.attrs).toStrictEqual({ x: '1 > 0 & AB' });
    expect(root?.children[0]?.text).toBe('<raw>t<');
  });

  it('leaves an out-of-range character reference as written', () => {
    const root = parseXml('<a x="&#1114112;&#xFFFFFFFF;ok"/>');

    expect(root?.children[0]?.attrs).toStrictEqual({ x: '&#1114112;&#xFFFFFFFF;ok' });
  });

  it('rejects mismatched and unterminated tags', () => {
    expect(parseXml('<a><b></a>')).toBeUndefined();
    expect(parseXml('<a>')).toBeUndefined();
    expect(parseXml('<a x="1')).toBeUndefined();
  });
});
