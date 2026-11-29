import { describe, expect, it } from 'vitest';

import { buildSeed, buildUserMessage, extractBrief } from '../src/prompt.ts';

describe('buildUserMessage', () => {
  const base = { filesRead: ['a.ts', 'b.ts'], filesModified: ['c.ts'], conversation: 'hello' };

  it('puts the focus, files and conversation in tags', () => {
    expect(buildUserMessage({ ...base, focus: 'fix the bug' })).toBe(
      '<focus>fix the bug</focus>\n<files_read>a.ts\nb.ts</files_read>\n<files_modified>c.ts</files_modified>\n<conversation>\nhello\n</conversation>',
    );
  });

  it('defaults the focus', () => {
    expect(buildUserMessage({ ...base, focus: '' })).toContain('<focus>Continue the current work.</focus>');
  });
});

describe('buildSeed', () => {
  it('wraps the brief', () => {
    expect(buildSeed('x')).toBe(
      'Continue from this handoff. Read the files it lists before changing anything.\n\n<handoff>\nx\n</handoff>',
    );
  });
});

describe('extractBrief', () => {
  it('takes the inner text of the first handoff block', () => {
    expect(extractBrief('pre <handoff>\n  one\n</handoff> <handoff>two</handoff>')).toBe('one');
  });

  it('uses the whole reply without tags', () => {
    expect(extractBrief('  plain reply \n')).toBe('plain reply');
  });
});
