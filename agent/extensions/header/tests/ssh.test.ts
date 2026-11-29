/* oxlint-disable unicorn/no-null, vitest/prefer-strict-equal -- test doubles and assertions favour readable cases over these style rules */
import { describe, expect, it } from 'vitest';

import { parseSshStatus } from '../src/ssh.ts';

describe('parseSshStatus', () => {
  it('is active with the default path when the path is missing', () => {
    expect(parseSshStatus({ active: { host: 'x' } })).toEqual({ active: true, path: '/' });
    expect(parseSshStatus({ active: { path: '' } })).toEqual({ active: true, path: '/' });
  });

  it('keeps a valid path', () => {
    expect(parseSshStatus({ active: { path: '/srv' } })).toEqual({ active: true, path: '/srv' });
  });

  it('is inactive for null', () => {
    expect(parseSshStatus({ active: null })).toEqual({ active: false });
  });

  it('ignores anything else', () => {
    for (const payload of ['active', {}, null, undefined, [], { active: 'yes' }, { active: [] }]) {
      expect(parseSshStatus(payload)).toBeUndefined();
    }
  });
});
