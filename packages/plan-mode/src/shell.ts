const SEPARATORS = new Set([';', '|', '&', '\n']);

const DOUBLE_QUOTE_ESCAPES = new Set(['$', '`', '"', '\\', '\n']);

export function splitSegments(
  command: string,
): Array<Array<string>> | undefined {
  const segments: Array<Array<string>> = [];
  let words: Array<string> = [];
  let word: string | undefined;
  const endWord = (): void => {
    if (word !== undefined) {
      words.push(word);
      word = undefined;
    }
  };
  let i = 0;
  while (i < command.length) {
    const char = command.charAt(i);
    if (char === '#' && word === undefined) {
      return undefined;
    }
    if (char === "'") {
      const end = command.indexOf("'", i + 1);
      if (end === -1 || command.slice(i + 1, end).includes('\n')) {
        return undefined;
      }
      word = (word ?? '') + command.slice(i + 1, end);
      i = end + 1;
    } else if (char === '"') {
      let text = '';
      let j = i + 1;
      while (j < command.length && command.charAt(j) !== '"') {
        const next = command.charAt(j + 1);
        if (command.charAt(j) === '\\' && DOUBLE_QUOTE_ESCAPES.has(next)) {
          text += next;
          j += 2;
        } else {
          text += command.charAt(j);
          j += 1;
        }
      }
      if (j >= command.length || text.includes('\n')) {
        return undefined;
      }
      word = (word ?? '') + text;
      i = j + 1;
    } else if (char === '\\') {
      const next = command.charAt(i + 1);
      if (next !== '\n') {
        word = (word ?? '') + next;
      }
      i += 2;
    } else if (SEPARATORS.has(char)) {
      endWord();
      segments.push(words);
      words = [];
      i += 1;
    } else if (/\s/.test(char)) {
      endWord();
      i += 1;
    } else {
      word = (word ?? '') + char;
      i += 1;
    }
  }
  endWord();
  segments.push(words);
  return segments;
}
