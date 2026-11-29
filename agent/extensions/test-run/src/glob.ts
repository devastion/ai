/** `node --test` options that take their value as the next word. */
const VALUE_FLAGS = new Set([
  '--test-reporter',
  '--test-reporter-destination',
  '--test-name-pattern',
  '--test-skip-pattern',
  '--import',
  '--require',
  '-r',
]);

/** An operator (`&&`, `;`, `|`) or a word, which may contain quoted parts. */
const TOKEN = /(?<op>[;&|]+)|(?<word>(?:"[^"]*"|'[^']*'|[^\s"';&|])+)/gu;
const QUOTED = /"(?<double>[^"]*)"|'(?<single>[^']*)'/gu;
const GLOB_TOKEN = /\*\*\/|\*\*|[*?{},]|[\s\S]/gu;
const GLOB_SIMPLE: Readonly<Record<string, string>> = {
  '**/': '(?:.*/)?',
  '**': '.*',
  '*': '[^/]*',
  '?': '[^/]',
  '{': '(?:',
};

function unquote(word: string): string {
  return word.replaceAll(
    QUOTED,
    (_whole, double: string | undefined, single: string | undefined) => double ?? single ?? '',
  );
}

/** Splits a shell line into commands, each a list of words with quotes removed. Stops at `&&`, `;` and `|`. */
export function splitCommands(line: string): string[][] {
  const commands: string[][] = [[]];
  for (const match of line.matchAll(TOKEN)) {
    const { op, word } = match.groups ?? {};
    if (op !== undefined) {
      commands.push([]);
    } else if (word !== undefined) {
      commands.at(-1)?.push(unquote(word));
    }
  }
  return commands.filter((command) => command.length > 0);
}

function globsAfter(words: readonly string[], at: number): string[] {
  const globs: string[] = [];
  let skipValue = false;
  for (const word of words.slice(at + 1)) {
    if (skipValue) {
      skipValue = false;
    } else if (VALUE_FLAGS.has(word)) {
      skipValue = true;
    } else if (!word.startsWith('-')) {
      globs.push(word);
    }
  }
  return globs;
}

/** The globs after `--test` in a `node --test` script; `undefined` when the script does not run it. */
export function nodeTestGlobs(script: string): string[] | undefined {
  for (const words of splitCommands(script)) {
    const at = words.indexOf('--test');
    if (words[0] === 'node' && at !== -1) {
      return globsAfter(words, at);
    }
  }
  return undefined;
}

export function globToRegExp(glob: string): RegExp {
  let depth = 0;
  const parts = [...glob.matchAll(GLOB_TOKEN)].map(([token = '']) => {
    if (token === '{') {
      depth += 1;
    }
    if (token === '}' && depth > 0) {
      depth -= 1;
      return ')';
    }
    if (token === ',' && depth > 0) {
      return '|';
    }
    return GLOB_SIMPLE[token] ?? token.replaceAll(/[.+^${}()|[\]\\]/gu, String.raw`\$&`);
  });
  return new RegExp(`^${parts.join('')}$`, 'u');
}

function normalize(path: string): string {
  return path.replace(/^\.\//u, '').replace(/\/$/u, '');
}

/** A target matches a glob when it is a path the glob selects, or a directory around such paths. */
export function matchesGlob(target: string, glob: string): boolean {
  const path = normalize(target);
  const pattern = normalize(glob);
  return (
    globToRegExp(pattern).test(path) ||
    path.startsWith(`${pattern}/`) ||
    pattern.startsWith(`${path}/`)
  );
}
