// Finds where a JSON text stops being valid. JSON.parse's message has no position under Bun ("JSON Parse error:
// Expected '}'"), so the warning would not say where to look.

export interface JsonErrorPosition {
  offset: number;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

/** Scans `text` as JSON; returns the offset of the first error, or -1. */
function scan(text: string): number {
  let i = 0;
  let stop = -1;
  const fail = (at: number): never => {
    stop = at;
    throw new Error('invalid JSON');
  };
  const space = (): void => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) {
      i++;
    }
  };
  const expect = (literal: string): void => {
    for (const char of literal) {
      if (text[i] !== char) {
        fail(i);
      }
      i++;
    }
  };
  const string = (): void => {
    expect('"');
    while (i < text.length && text[i] !== '"') {
      const code = text.charCodeAt(i);
      if (code < 0x20) {
        fail(i);
      }
      if (text[i] === '\\') {
        i++;
        if (text[i] === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) {
            fail(i);
          }
          i += 5;
          continue;
        }
        if (!String.raw`"\/bfnrt`.includes(text[i] ?? 'x')) {
          fail(i);
        }
      }
      i++;
    }
    expect('"');
  };
  const value = (): void => {
    space();
    const char = text[i];
    if (char === '{') {
      i++;
      space();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        space();
        string();
        space();
        expect(':');
        value();
        space();
        if (text[i] === ',') {
          i++;
          continue;
        }
        expect('}');
        return;
      }
    }
    if (char === '[') {
      i++;
      space();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (;;) {
        value();
        space();
        if (text[i] === ',') {
          i++;
          continue;
        }
        expect(']');
        return;
      }
    }
    if (char === '"') {
      return string();
    }
    if (char === 't') {
      return expect('true');
    }
    if (char === 'f') {
      return expect('false');
    }
    if (char === 'n') {
      return expect('null');
    }
    const number = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!number) {
      return fail(i);
    }
    i += number[0].length;
  };
  try {
    value();
    space();
    if (i < text.length) {
      fail(i);
    }
  } catch {
    return stop;
  }
  return -1;
}

/** The position of the first error in `text`, or of its end when the scanner finds none. */
export function locateJsonError(text: string): JsonErrorPosition {
  const bom = text.charCodeAt(0) === 0xfe_ff ? 1 : 0;
  const stop = scan(text.slice(bom));
  const offset = stop === -1 ? text.length : stop + bom;
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - (before.lastIndexOf('\n') + 1) + 1;
  return { offset, line, column };
}
