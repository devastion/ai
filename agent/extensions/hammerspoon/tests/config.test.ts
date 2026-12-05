import { afterEach, describe, expect, it } from 'vitest';

import { featureEnabled, parseConfig, readConfig } from '../src/config.ts';
import { TOKEN, tempConfig } from './bridge-server.ts';
import type { TempConfig } from './bridge-server.ts';

describe('parseConfig', () => {
  it('accepts a valid config and keeps features as written', () => {
    expect(parseConfig({ port: 1234, token: TOKEN, features: { beacon: false } })).toStrictEqual({
      port: 1234,
      token: TOKEN,
      features: { beacon: false },
    });
    expect(parseConfig({ port: 65_535, token: TOKEN })).toStrictEqual({ port: 65_535, token: TOKEN });
  });

  it('drops keys the extension never reads', () => {
    expect(parseConfig({ port: 1, token: TOKEN, extra: true })).toStrictEqual({ port: 1, token: TOKEN });
  });

  it('converts a token that only matches after string coercion, as the source did', () => {
    // The source ran `/^[0-9a-f]{64}$/.test(token)` and sent `pi:${token}`: both coerce.
    const fromArray = parseConfig({ port: 1, token: [TOKEN] });
    const fromNested = parseConfig({ port: 1, token: [[TOKEN]] });

    expect([fromArray.token, fromNested.token]).toStrictEqual([TOKEN, TOKEN]);
    expect([typeof fromArray.token, typeof fromNested.token]).toStrictEqual(['string', 'string']);
  });

  it.each([
    ['not an object', 'x'],
    ['null', null],
    ['an array', [1234, TOKEN]],
    ['missing port', { token: TOKEN }],
    ['port 0', { port: 0, token: TOKEN }],
    ['port above 65535', { port: 65_536, token: TOKEN }],
    ['fractional port', { port: 1.5, token: TOKEN }],
    ['string port', { port: '1234', token: TOKEN }],
    ['missing token', { port: 1234 }],
    ['short token', { port: 1234, token: TOKEN.slice(1) }],
    ['uppercase token', { port: 1234, token: TOKEN.toUpperCase() }],
    ['two-element array token', { port: 1234, token: [TOKEN, TOKEN] }],
    ['object token', { port: 1234, token: { value: TOKEN } }],
    ['numeric token', { port: 1234, token: 1e63 }],
  ])('rejects %s', (_label, value) => {
    expect(() => parseConfig(value)).toThrow('invalid bridge config');
  });
});

describe('readConfig', () => {
  let file: TempConfig | undefined;

  afterEach(async () => {
    await file?.remove();
    file = undefined;
  });

  it('reads and validates a file', async () => {
    file = await tempConfig({ port: 4321, token: TOKEN, features: { titlemap: false } });

    await expect(readConfig(file.path)).resolves.toStrictEqual({
      port: 4321,
      token: TOKEN,
      features: { titlemap: false },
    });
  });

  it('rejects bad JSON, bad values and a missing file', async () => {
    file = await tempConfig('{ not json');

    await expect(readConfig(file.path)).rejects.toThrow(SyntaxError);

    await file.write({ port: 4321, token: 'secret' });

    await expect(readConfig(file.path)).rejects.toThrow('invalid bridge config');
    await expect(readConfig(`${file.path}.missing`)).rejects.toThrow('ENOENT');
  });
});

describe('featureEnabled', () => {
  it('turns a feature off only for exactly false', () => {
    const cases: unknown[] = [
      undefined,
      null,
      'beacon',
      [false],
      {},
      { beacon: true },
      { beacon: 0 },
      { beacon: 'false' },
      { beacon: null },
      { beacon: false },
      { titlemap: false },
    ];

    expect(cases.map((features) => featureEnabled(features, 'beacon'))).toStrictEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      true,
    ]);
  });
});
