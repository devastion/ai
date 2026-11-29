import { describe, expect, it } from 'vitest';

import { parseTarget, sshDestination } from '../src/target.ts';

describe('parseTarget', () => {
  it('takes a bare host', () => {
    expect(parseTarget('devbox')).toStrictEqual({ host: 'devbox', path: undefined });
  });

  it('splits user, host and path', () => {
    expect(parseTarget('me@10.0.0.5:/srv/app')).toStrictEqual({ host: 'me@10.0.0.5', path: '/srv/app' });
  });

  it('keeps ~ for the remote shell', () => {
    expect(parseTarget('devbox:~/src/app')).toStrictEqual({ host: 'devbox', path: '~/src/app' });
  });

  it('reads a bracketed IPv6 host', () => {
    expect(parseTarget('[::1]:/srv')).toStrictEqual({ host: '[::1]', path: '/srv' });
    expect(parseTarget('me@[::1]')).toStrictEqual({ host: 'me@[::1]', path: undefined });
  });

  it('rejects a host that ssh would read as an option', () => {
    expect(() => parseTarget('-oProxyCommand=x')).toThrow(/starts with "-"/u);
  });

  it('rejects empty input and whitespace', () => {
    expect(() => parseTarget('')).toThrow(/empty host/u);
    expect(() => parseTarget('h p')).toThrow(/whitespace/u);
    expect(() => parseTarget('h\u0007')).toThrow(/control/u);
  });

  it('rejects an empty user or host part', () => {
    expect(() => parseTarget('me@')).toThrow(/empty/u);
    expect(() => parseTarget(':/srv')).toThrow(/empty host/u);
  });
});

describe('sshDestination', () => {
  it('drops IPv6 brackets', () => {
    expect(sshDestination('[::1]')).toBe('::1');
    expect(sshDestination('me@[::1]')).toBe('me@::1');
    expect(sshDestination('devbox')).toBe('devbox');
  });
});
