import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { clean } from '../src/clean.ts';
import { DEFAULT_KEEP } from '../src/patterns.ts';

function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
}

function protectedLines(text: string): string[] {
  return text.split('\n').filter((line) => DEFAULT_KEEP.some((re) => re.test(line)));
}

describe('clean', () => {
  it('removes colour codes and OSC sequences', () => {
    const input = '\u001B[31mred\u001B[0m text\n\u001B]8;;http://x\u0007link\u001B]8;;\u0007';

    expect(clean(input).text).toBe('red text\nlink');
    expect(clean(input).steps).toStrictEqual(['ansi']);
  });

  it('keeps the final state of a carriage-return line', () => {
    expect(clean('a\rb\rc').text).toBe('c');
    expect(clean('x\r\ny\r\n').text).toBe('x\ny\n');
  });

  it('drops npm deprecation noise and keeps the ERR! lines', () => {
    const input = fixture('npm-install.txt');
    const out = clean(input).text;

    expect(out).not.toContain('deprecated');
    expect(out).not.toContain('npm notice');
    expect(out).toContain('npm ERR! code ERESOLVE');
    expect(out).toContain('npm ERR! Found: react@17.0.2');
  });

  it('hides long runs of passing lines and keeps failures', () => {
    const input = fixture('vitest.txt');
    const out = clean(input).text;

    expect(out).toContain('[output-filter: 300 passing lines hidden]');
    expect(out).toContain(' × bad > adds');
    expect(out).toContain(' × bad > subtracts');
    expect(out).toContain(' FAIL  src/bad.test.ts > bad > adds');
    expect(out).toContain('Tests  2 failed | 300 passed (302)');
  });

  it('keeps short runs of passing lines', () => {
    const input = Array.from({ length: 9 }, (_, i) => `✓ t${String(i)}`).join('\n');

    expect(clean(input).text).toBe(input);
  });

  it('does not hide a passing-looking line that is protected', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `✓ t${String(i)}`);
    lines[5] = '✓ handles error output';
    const out = clean(lines.join('\n')).text;

    expect(out).toContain('✓ handles error output');
  });

  it('collapses identical lines', () => {
    expect(clean(Array.from({ length: 50 }, () => 'same').join('\n')).text).toBe('same (×50)');
  });

  it('collapses a protected line that repeats, keeping the line', () => {
    const out = clean(Array.from({ length: 5 }, () => 'error: boom').join('\n')).text;

    expect(out).toBe('error: boom (×5)');
  });

  it('collapses three or more blank lines into one', () => {
    expect(clean('a\n\n\n\nb\n\nc').text).toBe('a\n\nb\n\nc');
  });

  it('removes progress bars and docker layer lines', () => {
    const out = clean(fixture('docker-pull.txt')).text;

    expect(out).not.toContain('Waiting');
    expect(out).not.toContain('Pull complete');
    expect(out).toContain('Status: Downloaded newer image for node:latest');
  });

  it('keeps pytest failures and the summary', () => {
    const out = clean(fixture('pytest.txt')).text;

    expect(out).toContain('FAILED tests/test_bad.py::test_add - assert 3 == 4');
    expect(out).toContain('2 failed, 310 passed');
  });

  it('keeps every tsc error', () => {
    const input = fixture('tsc.txt');

    expect(clean(input).text).toBe(input);
  });

  it('keeps every protected line of every fixture', () => {
    for (const name of ['npm-install.txt', 'pytest.txt', 'vitest.txt', 'docker-pull.txt', 'tsc.txt']) {
      const input = fixture(name);
      const out = clean(input).text;
      for (const line of protectedLines(input)) {
        expect(out).toContain(line);
      }
    }
  });

  it('does not treat a markdown bullet as a spinner', () => {
    expect(clean('- item\n- other').text).toBe('- item\n- other');
  });

  it('counts noise hits per pattern', () => {
    const { noiseHits } = clean('npm notice a\nnpm notice b\nkeep');

    expect([...noiseHits.values()]).toStrictEqual([2]);
  });

  it('applies custom noise and keep patterns', () => {
    const noise = [/^chatter/u];

    expect(clean('chatter 1\nchatter error 2\nx', { noise, keep: [/error/u] }).text).toBe('chatter error 2\nx');
  });

  it('keeps protected text that a later carriage return overwrote', () => {
    const out = clean('error: boom\rProgress 100%\n').text;

    expect(out).toContain('error: boom');
    expect(out).toContain('Progress 100%');
  });

  it('does not treat a timestamp as a path:line:col location', () => {
    const noise = [/^12:34:56/u];

    expect(clean('12:34:56 npm\nsrc/a.ts:1:2 x', { noise }).text).toBe('src/a.ts:1:2 x');
  });

  it('keeps a protected line placed in the input of every step', () => {
    const keepLine = 'error: must survive';
    const noiseRun = Array.from({ length: 30 }, () => 'npm notice x');
    const passRun = Array.from({ length: 30 }, (_, i) => `✓ t${String(i)}`);
    const inputs: Record<string, string[]> = {
      ansi: [`\u001B[31m${keepLine}\u001B[0m`],
      'carriage return': [`${keepLine}\rProgress 50%\rProgress 100%`],
      noise: [...noiseRun, keepLine, ...noiseRun],
      'pass run': [...passRun, keepLine, ...passRun],
      repeats: [keepLine, keepLine, keepLine],
      blanks: ['', '', '', '', keepLine, '', '', '', ''],
    };
    const missing = Object.entries(inputs).flatMap(([name, lines]) =>
      clean(lines.join('\n')).text.includes(keepLine) ? [] : [name],
    );

    expect(missing).toStrictEqual([]);
  });
});
