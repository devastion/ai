import { describe, expect, it } from 'vite-plus/test';
import { VimEngine } from '../src/engine.ts';
import type { Buffer } from '../src/engine.ts';

const TOKEN = /<[A-Za-z-]+>|[\s\S]/gu;

function session(text: string, cursor = 0) {
  const engine = new VimEngine();
  engine.mode = 'normal';
  const buf: Buffer = { text, cursor };
  const press = (keys: string) => {
    for (const key of keys.match(TOKEN) ?? []) {
      if (engine.mode !== 'insert') {
        engine.handle(key, buf);
      } else if (key === '<Esc>') {
        engine.leaveInsert(buf);
      } else {
        engine.beginTyping(buf);
        buf.text =
          buf.text.slice(0, buf.cursor) + key + buf.text.slice(buf.cursor);
        buf.cursor += key.length;
      }
    }
    return buf;
  };
  return { engine, buf, press };
}

describe('operators with motions', () => {
  it('dw on the last word of a line keeps the line break', () => {
    const { press } = session('foo bar\nbaz', 4);
    expect(press('dw').text).toBe('foo \nbaz');
  });

  it('cw on the last character of a word changes only that character', () => {
    const { press } = session('a bc', 0);
    expect(press('cwX<Esc>').text).toBe('X bc');
  });

  it('dj on the last line does nothing', () => {
    const { press } = session('one\ntwo', 4);
    expect(press('dj').text).toBe('one\ntwo');
  });

  it('a count past the end of the line deletes to the end only', () => {
    const { press } = session('abc\ndef', 1);
    expect(press('9x').text).toBe('a\ndef');
  });

  it('99j stops at the last line', () => {
    const { buf, press } = session('a\nb\nc', 0);
    press('99j');
    expect(buf.cursor).toBe(4);
  });
});

describe('lines and registers', () => {
  it('dd on the last line removes the line break before it', () => {
    const { press } = session('one\ntwo', 4);
    expect(press('dd').text).toBe('one');
  });

  it('yyp duplicates the line below', () => {
    const { press } = session('one\ntwo', 0);
    expect(press('yyp').text).toBe('one\none\ntwo');
  });

  it('3J joins three lines with single spaces', () => {
    const { press } = session('a\n  b\nc', 0);
    expect(press('3J').text).toBe('a b c');
  });
});

describe('text objects', () => {
  it('ci" with no quotes on the line changes nothing', () => {
    const { buf, press } = session('plain', 0);
    press('ci"');
    expect(buf.text).toBe('plain');
  });

  it('ci" replaces the quoted text', () => {
    const { press } = session('say "hi there" now', 0);
    expect(press('ci"yo<Esc>').text).toBe('say "yo" now');
  });

  it('di( removes the contents of the enclosing parentheses', () => {
    const { press } = session('f(a, (b), c)', 6);
    expect(press('di(').text).toBe('f(a, (), c)');
  });

  it('daw removes the word and one adjacent space', () => {
    const { press } = session('one two three', 5);
    expect(press('daw').text).toBe('one three');
  });
});

describe('finds and brackets', () => {
  it('f then ; jumps to the next match', () => {
    const { buf, press } = session('a-b-c', 0);
    press('f-;');
    expect(buf.cursor).toBe(3);
  });

  it('t then ; moves past an adjacent match', () => {
    const { buf, press } = session('a-b-c', 0);
    press('t-;');
    expect(buf.cursor).toBe(2);
  });

  it('d% deletes through the matching bracket', () => {
    const { press } = session('x(a(b)c)y', 1);
    expect(press('d%').text).toBe('xy');
  });
});

describe('undo and repeat', () => {
  it('one u reverts a whole insert session', () => {
    const { press } = session('', 0);
    expect(press('ihello<Esc>').text).toBe('hello');
    expect(press('u').text).toBe('');
  });

  it('<C-r> redoes an undone change', () => {
    const { press } = session('abc', 0);
    press('xu');
    expect(press('<C-r>').text).toBe('bc');
  });

  it('. repeats a delete', () => {
    const { press } = session('a b c d', 0);
    expect(press('dw.').text).toBe('c d');
  });

  it('. repeats a change with its inserted text', () => {
    const { press } = session('one two', 0);
    expect(press('cwX<Esc>w.').text).toBe('X X');
  });
});

describe('visual mode', () => {
  it('viwd deletes the word under the cursor', () => {
    const { press } = session('one two', 0);
    expect(press('viwd').text).toBe(' two');
  });

  it('Vjd deletes whole lines', () => {
    const { press } = session('a\nb\nc', 0);
    expect(press('Vjd').text).toBe('c');
  });

  it('o swaps the selection ends', () => {
    const { engine, buf, press } = session('abcd', 1);
    press('vlo');
    expect(buf.cursor).toBe(1);
    expect(engine.selection(buf.text, buf.cursor)).toEqual({
      start: 1,
      end: 3,
    });
  });
});

describe('escape handling', () => {
  it('passes Esc through when idle in Normal mode', () => {
    const { engine, buf } = session('abc', 0);
    expect(engine.handle('<Esc>', buf)).toBe('passthrough');
  });

  it('consumes Esc while an operator is pending', () => {
    const { engine, buf, press } = session('abc', 0);
    press('d');
    expect(engine.handle('<Esc>', buf)).toBe('consumed');
    expect(engine.idle).toBe(true);
  });

  it('moves the cursor left when leaving Insert', () => {
    const { buf, press } = session('ab', 1);
    press('iX<Esc>');
    expect(buf.cursor).toBe(1);
  });
});
