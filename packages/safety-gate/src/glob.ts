const cache = new Map<string, RegExp>();

function toRegExp(glob: string): RegExp {
  const cached = cache.get(glob);
  if (cached) {
    return cached;
  }
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i] ?? '';
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          source += '(?:.*/)?';
          i += 2;
        } else {
          source += '.*';
          i += 1;
        }
      } else {
        source += '[^/]*';
      }
    } else if (c === '?') {
      source += '[^/]';
    } else {
      source += c.replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`);
    }
  }
  const regExp = new RegExp(`^${source}$`);
  cache.set(glob, regExp);
  return regExp;
}

export function matchesGlob(
  glob: string,
  absolute: string,
  relative: string,
): boolean {
  if (!glob.includes('/')) {
    return toRegExp(glob).test(absolute.slice(absolute.lastIndexOf('/') + 1));
  }
  if (glob.startsWith('/')) {
    return toRegExp(glob).test(absolute);
  }
  if (glob.startsWith('**/')) {
    return toRegExp(glob).test(absolute) || toRegExp(glob).test(relative);
  }
  return toRegExp(glob).test(relative);
}

interface CharSet {
  chars: ReadonlySet<string>;
  negated: boolean;
}

type Part =
  | { kind: 'char'; set: CharSet }
  | { kind: 'star'; set: CharSet; first: CharSet }
  | { kind: 'directories' }
  | { kind: 'subtree' };

interface State {
  next: Array<number>;
  steps: Array<{ set: CharSet; to: number }>;
}

interface Automaton {
  states: Array<State>;
  accept: number;
}

const ANY: CharSet = { chars: new Set(), negated: true };
const NOT_SLASH: CharSet = { chars: new Set(['/']), negated: true };
const NOT_SLASH_OR_DOT: CharSet = { chars: new Set(['/', '.']), negated: true };

function only(c: string): CharSet {
  return { chars: new Set([c]), negated: false };
}

function intersects(a: CharSet, b: CharSet): boolean {
  if (a.negated && b.negated) {
    return true;
  }
  if (!a.negated && !b.negated) {
    return [...a.chars].some((c) => b.chars.has(c));
  }
  const [positive, negative] = a.negated ? [b, a] : [a, b];
  return [...positive.chars].some((c) => !negative.chars.has(c));
}

function automaton(parts: ReadonlyArray<Part>): Automaton {
  const states: Array<State> = [];
  const add = (): number => states.push({ next: [], steps: [] }) - 1;
  const at = (state: number): State => states[state] ?? { next: [], steps: [] };
  let current = add();
  for (const part of parts) {
    const end = add();
    if (part.kind === 'char') {
      at(current).steps.push({ set: part.set, to: end });
    } else if (part.kind === 'star') {
      const loop = add();
      at(current).next.push(end);
      at(current).steps.push({ set: part.first, to: loop });
      at(loop).steps.push({ set: part.set, to: loop });
      at(loop).next.push(end);
    } else {
      const loop = add();
      at(current).next.push(end);
      if (part.kind === 'directories') {
        at(current).next.push(loop);
        at(loop).steps.push(
          { set: ANY, to: loop },
          { set: only('/'), to: end },
        );
      } else {
        at(current).steps.push({ set: only('/'), to: loop });
        at(loop).steps.push({ set: ANY, to: loop });
        at(loop).next.push(end);
      }
    }
    current = end;
  }
  return { states, accept: current };
}

function intersect(a: Automaton, b: Automaton): boolean {
  const seen = new Set<string>();
  const queue: Array<[number, number]> = [[0, 0]];
  for (let pair = queue.pop(); pair; pair = queue.pop()) {
    const [p, q] = pair;
    const key = `${p},${q}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (p === a.accept && q === b.accept) {
      return true;
    }
    const left = a.states[p];
    const right = b.states[q];
    if (!left || !right) {
      continue;
    }
    queue.push(
      ...left.next.map((n): [number, number] => [n, q]),
      ...right.next.map((n): [number, number] => [p, n]),
    );
    for (const step of left.steps) {
      for (const other of right.steps) {
        if (intersects(step.set, other.set)) {
          queue.push([step.to, other.to]);
        }
      }
    }
  }
  return false;
}

function bracket(
  pattern: string,
  start: number,
): { members: Set<string>; negated: boolean; end: number } | undefined {
  let i = start + 1;
  const negated = pattern[i] === '!' || pattern[i] === '^';
  if (negated) {
    i += 1;
  }
  const members = new Set<string>();
  const first = i;
  while (i < pattern.length && (pattern[i] !== ']' || i === first)) {
    const c = pattern[i] ?? '';
    const to = pattern[i + 2];
    if (pattern[i + 1] === '-' && to !== undefined && to !== ']') {
      for (let code = c.charCodeAt(0); code <= to.charCodeAt(0); code += 1) {
        members.add(String.fromCharCode(code));
      }
      i += 3;
    } else {
      members.add(c);
      i += 1;
    }
  }
  return i < pattern.length ? { members, negated, end: i } : undefined;
}

function shellParts(pattern: string): Array<Part> {
  const parts: Array<Part> = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i] ?? '';
    const leading = i === 0 || pattern[i - 1] === '/';
    const wild = leading ? NOT_SLASH_OR_DOT : NOT_SLASH;
    const range = c === '[' ? bracket(pattern, i) : undefined;
    if (c === '\\' && i + 1 < pattern.length) {
      parts.push({ kind: 'char', set: only(pattern[i + 1] ?? '') });
      i += 1;
    } else if (c === '*') {
      parts.push({ kind: 'star', set: NOT_SLASH, first: wild });
      while (pattern[i + 1] === '*') {
        i += 1;
      }
    } else if (c === '?') {
      parts.push({ kind: 'char', set: wild });
    } else if (range) {
      const { members, negated, end } = range;
      if (negated) {
        members.add('/');
        if (leading) {
          members.add('.');
        }
      } else {
        members.delete('/');
        if (leading) {
          members.delete('.');
        }
      }
      parts.push({ kind: 'char', set: { chars: members, negated } });
      i = end;
    } else {
      parts.push({ kind: 'char', set: only(c) });
    }
  }
  return parts;
}

function globParts(glob: string): Array<Part> {
  const parts: Array<Part> = [];
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i] ?? '';
    if (c === '*' && glob[i + 1] === '*' && glob[i + 2] === '/') {
      parts.push({ kind: 'directories' });
      i += 2;
    } else if (c === '*' && glob[i + 1] === '*') {
      parts.push({ kind: 'star', set: ANY, first: ANY });
      i += 1;
    } else if (c === '*') {
      parts.push({ kind: 'star', set: NOT_SLASH, first: NOT_SLASH });
    } else if (c === '?') {
      parts.push({ kind: 'char', set: NOT_SLASH });
    } else {
      parts.push({ kind: 'char', set: only(c) });
    }
  }
  return parts;
}

function overlaps(pattern: string, glob: string): boolean {
  return intersect(automaton(shellParts(pattern)), automaton(globParts(glob)));
}

function hasLiteral(segment: string): boolean {
  return /[^*?[\]]/.test(segment.replaceAll(/\[[^\]]*\]/g, ''));
}

export function couldMatchGlob(
  glob: string,
  absolute: string,
  relative: string,
): boolean {
  if (!glob.includes('/')) {
    const name = absolute.slice(absolute.lastIndexOf('/') + 1);
    return hasLiteral(name) && overlaps(name, glob);
  }
  if (glob.startsWith('/')) {
    return overlaps(absolute, glob);
  }
  if (glob.startsWith('**/')) {
    return overlaps(absolute, glob) || overlaps(relative, glob);
  }
  return overlaps(relative, glob);
}

export function couldMatchPath(
  pattern: string,
  path: string,
  subtree: boolean,
): boolean {
  const parts = Array.from(path, (c): Part => ({ kind: 'char', set: only(c) }));
  return intersect(
    automaton(shellParts(pattern)),
    automaton(subtree ? [...parts, { kind: 'subtree' }] : parts),
  );
}
