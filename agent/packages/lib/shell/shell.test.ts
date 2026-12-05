import { describe, expect, it } from 'vitest';

import { tokenize, UNPARSABLE } from './index.ts';

function texts(command: string): string[][] {
  const parsed = tokenize(command);
  if (parsed === UNPARSABLE) {
    throw new Error(`unparsable: ${command}`);
  }
  return parsed.map((simple) => simple.words.map((word) => word.text));
}

describe('tokenize', () => {
  it('splits words, strips quotes and separates commands', () => {
    expect(texts(`ls -la "my dir" 'a b' | wc -l && echo ''; pwd\nid`)).toStrictEqual([
      ['ls', '-la', 'my dir', 'a b'],
      ['wc', '-l'],
      ['echo', ''],
      ['pwd'],
      ['id'],
    ]);
  });

  it('joins adjacent quoted and plain parts into one word', () => {
    expect(texts(`find . -name x'-delete'`)).toStrictEqual([['find', '.', '-name', 'x-delete']]);
    expect(texts(`find . '-delete'`)).toStrictEqual([['find', '.', '-delete']]);
  });

  it('flags unquoted $ and globs but not quoted ones', () => {
    const parsed = tokenize(`ls $X *.ts "$Y" '$Z' "*" a?b [ab]`);
    if (parsed === UNPARSABLE) {
      throw new Error('unparsable');
    }
    const flags = parsed.flatMap((simple) => simple.words.map((word) => word.dynamic));

    expect(flags).toStrictEqual([false, true, true, true, false, false, true, true]);
  });

  it('reports redirects with their target and fd', () => {
    const parsed = tokenize('cat a > out 2>&1 >> log &> all < in 2> /dev/null');

    expect(parsed).toStrictEqual([
      {
        words: [
          { text: 'cat', dynamic: false },
          { text: 'a', dynamic: false },
        ],
        ops: [
          { op: '>', target: { text: 'out', dynamic: false } },
          { op: '2>&', target: { text: '1', dynamic: false } },
          { op: '>>', target: { text: 'log', dynamic: false } },
          { op: '&>', target: { text: 'all', dynamic: false } },
          { op: '<', target: { text: 'in', dynamic: false } },
          { op: '2>', target: { text: '/dev/null', dynamic: false } },
        ],
      },
    ]);
  });

  it('reports a background & and starts a new command after it', () => {
    expect(tokenize('sleep 1 & ls')).toStrictEqual([
      {
        words: [
          { text: 'sleep', dynamic: false },
          { text: '1', dynamic: false },
        ],
        ops: [{ op: '&' }],
      },
      { words: [{ text: 'ls', dynamic: false }], ops: [] },
    ]);
  });

  it('treats a # inside a word as text', () => {
    expect(texts('git log a#b')).toStrictEqual([['git', 'log', 'a#b']]);
  });

  it.each([
    ['heredoc', 'cat <<EOF\nx\nEOF'],
    ['here-string', 'cat <<< x'],
    ['input process substitution', 'diff <(ls) b'],
    ['output process substitution', 'tee >(cat)'],
    ['ANSI-C quote', String.raw`echo $'a\nb'`],
    // oxlint-disable-next-line eslint/no-template-curly-in-string -- the shell text is the input under test
    ['parameter expansion', 'echo ${HOME}'],
    ['command substitution', 'echo $(id)'],
    ['quoted command substitution', 'echo "$(id)"'],
    ['backtick', 'echo `id`'],
    ['backslash newline', 'ls \\\n-la'],
    ['backslash escape', String.raw`find . -dele\te`],
    ['backslash in double quotes', String.raw`echo "a\"b"`],
    ['brace expansion', 'find . -dele{te,}'],
    ['unclosed single quote', "echo 'abc"],
    ['unclosed double quote', 'echo "abc'],
    ['subshell', '(ls)'],
    ['group', '{ ls; }'],
    ['comment', 'ls # rm'],
    ['redirect without target', 'ls >'],
  ])('returns UNPARSABLE for %s', (_name, command) => {
    expect(tokenize(command)).toBe(UNPARSABLE);
  });
});
