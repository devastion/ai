import { posix } from 'node:path';

// Enforcement must not depend on the more permissive display tokenizer.
export function segments(command: string) {
  type Redirect = { path: string; write: boolean };
  const result: Array<{
    words: Array<string>;
    redirects: Array<Redirect>;
    end: string;
  }> = [];
  let words: Array<string> = [];
  let redirects: Array<Redirect> = [];
  let quote = '';
  let word = '';
  let redirect = '';
  let started = false;
  function flush() {
    if (started) {
      if (redirect) {
        redirects.push({ path: word, write: redirect === '>' });
      } else {
        words.push(word);
      }
      word = '';
      redirect = '';
      started = false;
    }
  }
  for (let i = 0; i < command.length; i++) {
    const c = command.charAt(i);
    const next = command[i + 1];
    if (quote !== "'" && c === '\\') {
      if (!next) {
        return;
      }
      if (next !== '\n') {
        word += next;
        started = true;
      }
      i++;
    } else if (quote !== "'" && (c === '`' || (c === '$' && next === '('))) {
      return;
    } else if (quote) {
      if (c === quote) {
        quote = '';
      } else {
        word += c;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
      started = true;
    } else if (c === '#' && !started) {
      const end = command.indexOf('\n', i);
      i = end < 0 ? command.length : end - 1;
    } else if (';&|()\n'.includes(c)) {
      flush();
      if (redirect) {
        return;
      }
      result.push({ words, redirects, end: c });
      words = [];
      redirects = [];
    } else if (c === '>' || c === '<') {
      flush();
      if (c === '<' && next === '<') {
        return;
      }
      redirect = c;
      if (next === '>' || next === '&') {
        i++;
      }
    } else if (/\s/u.test(c)) {
      flush();
    } else {
      word += c;
      started = true;
    }
  }
  flush();
  if (!quote && !redirect) {
    result.push({ words, redirects, end: '' });
    return result;
  }
}

export function executable(words: Array<string>) {
  let i = 0;
  let privileged = false;
  while (i < words.length) {
    const word = words[i++] ?? '';
    if (/^[A-Za-z_]\w*=/u.test(word)) {
      continue;
    }
    const name = posix.basename(word).toLowerCase();
    if (
      ![
        'command',
        'exec',
        'env',
        'sudo',
        'doas',
        'nohup',
        'time',
        'xargs',
        'timeout',
        'if',
        'then',
        'else',
        'do',
        '!',
        '{',
      ].includes(name)
    ) {
      return { name, args: words.slice(i), privileged };
    }
    privileged ||= name === 'sudo' || name === 'doas';
    while (words[i]?.startsWith('-')) {
      if (
        ['-u', '-g', '-C', '-n', '-I', '--user', '--chdir'].includes(
          words[i] ?? '',
        ) &&
        !(name === 'sudo' && words[i] === '-n')
      ) {
        i++;
      }
      i++;
    }
    if (name === 'timeout') {
      i++;
    }
  }
  return { name: '', args: [], privileged };
}
