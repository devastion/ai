import { describe, expect, it } from 'vitest';

import { parseHostEntries } from '../src/sshconfig.ts';

describe('parseHostEntries', () => {
  it('drops wildcard patterns', () => {
    expect(parseHostEntries('Host devbox *.corp gh')).toStrictEqual(['devbox', 'gh']);
  });

  it('ignores negations, other keys and comments, and removes duplicates', () => {
    const text = ['# Host hidden', 'Host a !b', '  HostName example.com', 'host=c', 'Host a', 'Host *'].join('\n');

    expect(parseHostEntries(text)).toStrictEqual(['a', 'c']);
  });
});
