const SED_COMMANDS = new Set([
  'p',
  'P',
  '=',
  'l',
  'q',
  'Q',
  'd',
  'D',
  'n',
  'N',
  'g',
  'G',
  'h',
  'H',
  'x',
  'z',
  'F',
  '{',
  '}',
]);

const SED_SUBSTITUTE_FLAGS = /^[gpiImM0-9]*$/;

const SED_LONG_FLAGS = new Set([
  '--quiet',
  '--silent',
  '--regexp-extended',
  '--null-data',
  '--separate',
  '--posix',
  '--debug',
  '--sandbox',
  '--unbuffered',
]);

const QUIET = new Set(['--quiet', '--silent']);

function skipDelimited(script: string, start: number, delimiter: string) {
  let i = start;
  while (i < script.length && script.charAt(i) !== delimiter) {
    if (script.charAt(i) === '\n') {
      return -1;
    }
    i += script.charAt(i) === '\\' ? 2 : 1;
  }
  return i < script.length ? i + 1 : -1;
}

function skipAddress(script: string, start: number): number {
  const char = script.charAt(start);
  if (char === '/') {
    const end = skipDelimited(script, start + 1, '/');
    return end === -1
      ? -1
      : end + (/^[IM]*/.exec(script.slice(end))?.[0].length ?? 0);
  }
  if (char === '\\') {
    return skipDelimited(script, start + 2, script.charAt(start + 1));
  }
  const match = /^(?:\$|[+~]?\d+(?:~\d+)?)/.exec(script.slice(start));
  return start + (match?.[0].length ?? 0);
}

function skipBlank(script: string, start: number): number {
  return start + (/^\s*/.exec(script.slice(start))?.[0].length ?? 0);
}

function isSafeSedScript(script: string): boolean {
  let i = 0;
  while (i < script.length) {
    i = skipBlank(script, i);
    if (i >= script.length) {
      break;
    }
    const char = script.charAt(i);
    if (char === ';') {
      i += 1;
      continue;
    }
    if (char === '#') {
      const end = script.indexOf('\n', i);
      i = end === -1 ? script.length : end;
      continue;
    }
    i = skipAddress(script, i);
    if (i !== -1 && script.charAt(i) === ',') {
      i = skipAddress(script, i + 1);
    }
    if (i === -1) {
      return false;
    }
    i = skipBlank(script, i);
    if (script.charAt(i) === '!') {
      i = skipBlank(script, i + 1);
    }
    const command = script.charAt(i);
    if (command === 's' || command === 'y') {
      const delimiter = script.charAt(i + 1);
      if (delimiter === '' || delimiter === '\\' || delimiter === '\n') {
        return false;
      }
      const middle = skipDelimited(script, i + 2, delimiter);
      const end = middle === -1 ? -1 : skipDelimited(script, middle, delimiter);
      if (end === -1) {
        return false;
      }
      const flags = /^[^;}\s]*/.exec(script.slice(end))?.[0] ?? '';
      if (command === 's' ? !SED_SUBSTITUTE_FLAGS.test(flags) : flags !== '') {
        return false;
      }
      i = end + flags.length;
    } else if (SED_COMMANDS.has(command)) {
      i += 1;
      if ('qQl'.includes(command)) {
        i += /^\s*\d*/.exec(script.slice(i))?.[0].length ?? 0;
      }
    } else {
      return false;
    }
  }
  return true;
}

export function isReadOnlySed(args: ReadonlyArray<string>): boolean {
  const scripts: Array<string> = [];
  let quiet = false;
  let operands = 0;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-e' || arg === '--expression') {
      scripts.push(args[i + 1] ?? '');
      i += 1;
    } else if (arg.startsWith('--expression=')) {
      scripts.push(arg.slice('--expression='.length));
    } else if (arg.startsWith('--')) {
      if (!SED_LONG_FLAGS.has(arg)) {
        return false;
      }
      quiet ||= QUIET.has(arg);
    } else if (arg.startsWith('-') && arg !== '-') {
      const cluster = /^-([nErsuz]*)(?:e(.*))?$/.exec(arg);
      if (cluster === null) {
        return false;
      }
      quiet ||= (cluster[1] ?? '').includes('n');
      if (cluster[2] !== undefined) {
        scripts.push(cluster[2] === '' ? (args[i + 1] ?? '') : cluster[2]);
        i += cluster[2] === '' ? 1 : 0;
      }
    } else if (scripts.length === 0 && operands === 0) {
      scripts.push(arg);
      operands += 1;
    } else {
      operands += 1;
    }
  }
  return quiet && scripts.length > 0 && scripts.every(isSafeSedScript);
}

export function isReadOnlyAwk(args: ReadonlyArray<string>): boolean {
  let program: string | undefined;
  for (let i = 0; i < args.length && program === undefined; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '-F' || arg === '-v') {
      i += 1;
    } else if (arg === '--') {
      program = args[i + 1];
    } else if (arg.startsWith('-F') || arg.startsWith('-v')) {
      continue;
    } else if (arg.startsWith('-') && arg !== '-') {
      return false;
    } else {
      program = arg;
    }
  }
  return program !== undefined && !/\bsystem\s*\(|[>|@]/.test(program);
}
