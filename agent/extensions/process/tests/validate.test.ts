import { describe, expect, it } from 'vitest';

import { checkLines, checkName, checkReady, checkRegex, displayCwd, isInsideRoot } from '../src/validate.ts';

describe('checkName', () => {
  it.each(['a', 'dev-server', 'web2', 'a'.repeat(32)])('accepts %s', (name) => {
    expect(checkName(name)).toStrictEqual({ ok: true, value: name });
  });

  it.each(['', 'Dev', 'a_b', '-a', 'a-', 'a--b', 'a b', 'a'.repeat(33)])('rejects %j', (name) => {
    expect(checkName(name)).toMatchObject({ ok: false });
  });

  it('requires a name', () => {
    expect(checkName()).toStrictEqual({ ok: false, error: 'name is required' });
  });
});

describe('checkLines', () => {
  it('defaults to 50 and caps at 400', () => {
    expect(checkLines()).toStrictEqual({ ok: true, value: 50 });
    expect(checkLines(1000)).toStrictEqual({ ok: true, value: 400 });
    expect(checkLines(7)).toStrictEqual({ ok: true, value: 7 });
  });

  it('rejects zero and fractions', () => {
    expect(checkLines(0)).toMatchObject({ ok: false });
    expect(checkLines(1.5)).toMatchObject({ ok: false });
  });
});

describe('checkRegex', () => {
  it('compiles a source and reports a bad one', () => {
    const good = checkRegex('ready', 'filter');
    expect(good).toMatchObject({ ok: true });
    expect(checkRegex('(', 'filter')).toMatchObject({ ok: false });
    expect(checkRegex('', 'filter')).toMatchObject({ ok: true });
  });
});

describe('checkReady', () => {
  it('passes undefined through', () => {
    expect(checkReady(undefined, 60)).toMatchObject({ ok: true });
  });

  it('uses the default timeout and caps at 600 s', () => {
    expect(checkReady({ port: 3000 }, 60)).toMatchObject({ ok: true, value: { timeoutMs: 60_000 } });
    expect(checkReady({ port: 3000, timeoutSec: 9999 }, 60)).toMatchObject({
      value: { timeoutMs: 600_000 },
    });
  });

  it('rejects an empty check, a bad port, a bad pattern and a bad timeout', () => {
    expect(checkReady({}, 60)).toMatchObject({ ok: false });
    expect(checkReady({ port: 0 }, 60)).toMatchObject({ ok: false });
    expect(checkReady({ port: 70_000 }, 60)).toMatchObject({ ok: false });
    expect(checkReady({ pattern: '(' }, 60)).toMatchObject({ ok: false });
    expect(checkReady({ port: 1, timeoutSec: 0 }, 60)).toMatchObject({ ok: false });
  });
});

describe('isInsideRoot', () => {
  it('accepts the root and its children, refuses siblings and parents', () => {
    const targets = ['/p', '/p/a/b', '/p-other', '/', '/q/p'];
    expect(targets.map((target) => isInsideRoot('/p', target))).toStrictEqual([true, true, false, false, false]);
  });

  it('shows the cwd relative to the root', () => {
    expect(displayCwd('/p', '/p')).toBe('.');
    expect(displayCwd('/p', '/p/web')).toBe('web');
  });
});
