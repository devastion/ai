import { describe, expect, it } from 'vitest';

import { quote, quotePath } from '../src/quote.ts';

describe('quote', () => {
  it('escapes single quotes and neutralises substitutions', () => {
    expect(quote("it's $(x)")).toBe(String.raw`'it'\''s $(x)'`);
  });

  it('quotes backticks and the empty string', () => {
    expect(quote('`id`')).toBe("'`id`'");
    expect(quote('')).toBe("''");
  });
});

describe('quotePath', () => {
  it('leaves a leading ~ unquoted', () => {
    expect(quotePath('~')).toBe('~');
    expect(quotePath('~/my dir/a')).toBe("~/'my dir/a'");
  });

  it('quotes everything else', () => {
    expect(quotePath('/srv/a b')).toBe("'/srv/a b'");
    expect(quotePath('~other/x')).toBe("'~other/x'");
  });
});
