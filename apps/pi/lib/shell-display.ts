const CONNECTORS = new Set(['&&', '||', '|', ';']);
export function unwrapShell(tokens: ReadonlyArray<string>): Array<string> {
  const shell = tokens[0]?.replaceAll('\\', '/').split('/').at(-1);
  if (
    tokens.length === 3 &&
    (shell === 'bash' || shell === 'sh' || shell === 'zsh') &&
    /^-l?c$/u.test(tokens[1] ?? '')
  ) {
    return unwrapShell(shellSplit(tokens[2] ?? ''));
  }
  return [...tokens];
}

export function stripRedirections(command: string): string | undefined {
  let mutates = false;
  const stripped = command.replaceAll(
    /(^|\s)\d*(<|>{1,2})(&?)\s*(\S+)/gu,
    (_, lead: string, op: string, amp: string, target: string) => {
      if (op !== '<' && amp === '' && target !== '/dev/null') {
        mutates = true;
      }
      return lead;
    },
  );
  return mutates ? undefined : stripped;
}

export function splitOnConnectors(
  tokens: ReadonlyArray<string>,
): Array<Array<string>> {
  const parts: Array<Array<string>> = [[]];
  for (const token of tokens) {
    if (CONNECTORS.has(token)) {
      parts.push([]);
    } else {
      parts.at(-1)?.push(token);
    }
  }
  return parts.filter((part) => part.length > 0);
}

export function shellSplit(input: string): Array<string> {
  const tokens: Array<string> = [];
  let current = '';
  let quoted = false;
  let quote: "'" | '"' | undefined;
  const flush = () => {
    if (current.length > 0 || quoted) {
      tokens.push(current);
    }
    current = '';
    quoted = false;
  };
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] ?? '';
    const next = input[index + 1];
    if (quote) {
      if (char === quote) {
        quote = undefined;
      } else if (char === '\\' && quote === '"' && next !== undefined) {
        current += next;
        index += 1;
      } else {
        current += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      quoted = true;
    } else if (char === '\\' && next !== undefined) {
      current += next;
      index += 1;
    } else if ((char === '&' || char === '|') && next === char) {
      flush();
      tokens.push(char + char);
      index += 1;
    } else if (char === '&' || char === '<' || char === '>') {
      flush();
      tokens.push(char);
    } else if (char === '|' || char === ';' || char === '\n') {
      flush();
      tokens.push(char === '\n' ? ';' : char);
    } else if (/\s/u.test(char)) {
      flush();
    } else {
      current += char;
    }
  }
  flush();
  return tokens;
}
