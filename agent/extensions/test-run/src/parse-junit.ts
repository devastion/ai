/* oxlint-disable eslint/no-param-reassign -- the tally and the element stack are accumulators that the helpers below fill */
import { firstFrames, messageOf, parseFrames, relativeTo } from './frames.ts';
import type { Frame } from './frames.ts';
import { SUITE_SEPARATOR } from './types.ts';
import type { Failure, Parsed, RunnerName } from './types.ts';

type Element = {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Element[];
  text: string;
};

const ENTITY = /&(?<body>#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/giu;
const ATTRIBUTE = /(?<key>[\w:.-]+)\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)')/gu;
const NAMED: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};
const HEX = 16;
const HEX_PREFIX = '#x';
/** The pseudo root and one real element: a closing tag needs both. */
const MIN_OPEN = 2;
const DECIMAL = 10;
const MAX_CODE_POINT = 1_114_111;

function decode(text: string): string {
  return text.replaceAll(ENTITY, (_whole, body: string) => {
    const named = NAMED[body.toLowerCase()];
    if (named !== undefined) {
      return named;
    }
    const code = body.startsWith(HEX_PREFIX)
      ? Number.parseInt(body.slice(HEX_PREFIX.length), HEX)
      : Number.parseInt(body.slice(1), DECIMAL);
    // An out-of-range reference is not a character: keep it as written.
    return Number.isInteger(code) && code >= 0 && code <= MAX_CODE_POINT
      ? String.fromCodePoint(code)
      : `&${body};`;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTRIBUTE)) {
    const { key = '', double, single } = match.groups ?? {};
    attrs[key] = decode(double ?? single ?? '');
  }
  return attrs;
}

/** Index of the `>` that ends the tag opened at `from`, skipping quoted attribute values. */
function tagEnd(src: string, from: number): number {
  let quote = '';
  for (let i = from; i < src.length; i += 1) {
    const ch = src.charAt(i);
    if (quote !== '') {
      quote = ch === quote ? '' : quote;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

type Token =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'open';
      readonly name: string;
      readonly attrs: Readonly<Record<string, string>>;
      readonly selfClosing: boolean;
    }
  | { readonly kind: 'close'; readonly name: string }
  | { readonly kind: 'skip' }
  | { readonly kind: 'bad' };

type Step = { readonly token: Token; readonly next: number };

const MARKUP: ReadonlyArray<{ open: string; close: string; text: boolean }> = [
  { open: '<!--', close: '-->', text: false },
  { open: '<?', close: '?>', text: false },
  { open: '<![CDATA[', close: ']]>', text: true },
];

function markupStep(src: string, at: number): Step | undefined {
  const markup = MARKUP.find((item) => src.startsWith(item.open, at));
  if (markup === undefined) {
    return undefined;
  }
  const end = src.indexOf(markup.close, at);
  if (end === -1) {
    return { token: { kind: 'bad' }, next: src.length };
  }
  const token: Token = markup.text
    ? { kind: 'text', text: src.slice(at + markup.open.length, end) }
    : { kind: 'skip' };
  return { token, next: end + markup.close.length };
}

function tagStep(src: string, at: number): Step {
  const end = tagEnd(src, at + 1);
  if (end === -1) {
    return { token: { kind: 'bad' }, next: src.length };
  }
  const inner = src.slice(at + 1, end);
  const next = end + 1;
  if (inner.startsWith('!')) {
    return { token: { kind: 'skip' }, next };
  }
  if (inner.startsWith('/')) {
    return { token: { kind: 'close', name: inner.slice(1).trim() }, next };
  }
  const selfClosing = inner.endsWith('/');
  const body = selfClosing ? inner.slice(0, -1) : inner;
  const [name = ''] = body.split(/\s/u);
  return {
    token: { kind: 'open', name, attrs: parseAttributes(body.slice(name.length)), selfClosing },
    next,
  };
}

function nextStep(src: string, at: number): Step {
  const lt = src.indexOf('<', at);
  if (lt === -1) {
    return { token: { kind: 'text', text: decode(src.slice(at)) }, next: src.length };
  }
  if (lt > at) {
    return { token: { kind: 'text', text: decode(src.slice(at, lt)) }, next: lt };
  }
  return markupStep(src, lt) ?? tagStep(src, lt);
}

/** Adds one token to the open element; `false` when the token breaks the nesting. */
function apply(stack: Element[], token: Token): boolean {
  const current = stack.at(-1);
  if (current === undefined || token.kind === 'bad') {
    return false;
  }
  if (token.kind === 'text') {
    current.text += token.text;
  } else if (token.kind === 'open') {
    const element: Element = { name: token.name, attrs: token.attrs, children: [], text: '' };
    current.children.push(element);
    if (!token.selfClosing) {
      stack.push(element);
    }
  } else if (token.kind === 'close') {
    if (stack.length < MIN_OPEN || current.name !== token.name) {
      return false;
    }
    stack.pop();
  }
  return true;
}

/**
 * A small XML reader for JUnit reports: elements, attributes, text, CDATA and entities. `undefined`
 * for anything unbalanced, which is what a report cut off by a kill looks like.
 */
export function parseXml(src: string): Element | undefined {
  const top: Element = { name: '', attrs: {}, children: [], text: '' };
  const stack: Element[] = [top];
  let at = 0;
  while (at < src.length) {
    const step = nextStep(src, at);
    if (!apply(stack, step.token)) {
      return undefined;
    }
    at = step.next;
  }
  return stack.length === 1 && top.children.length > 0 ? top : undefined;
}

type Tally = { failed: number; passed: number; skipped: number; failures: Failure[] };

const RESULT_TAGS = new Set(['failure', 'error']);
const GENERIC_SUITE = 'pytest';

/** pytest puts `module.path.Class` in `classname`; keep the class part. */
function suitesFromClassname(classname: string, file: string): string[] {
  if (classname === '' || classname === 'test') {
    return [];
  }
  const module = file.replace(/\.py$/u, '').replaceAll('/', '.');
  const rest = classname.startsWith(`${module}.`) ? classname.slice(module.length + 1) : classname;
  return classname === module ? [] : rest.split('.');
}

const LOAD_NAME = 'file failed to load';

type Located = { readonly file: string; readonly loadError: boolean };

/** A top-level case named after its file (node) or a case without a class (pytest collection). */
function isLoadError(testcase: Element, file: string | undefined): boolean {
  const { name = '', classname = '' } = testcase.attrs;
  return classname === '' || (classname === 'test' && name === file?.split('/').at(-1));
}

/** Where a failing test case lives, and whether the whole file failed rather than one test. */
function locate(testcase: Element, frames: readonly Frame[], root: string): Located {
  const { classname = '', file: declared } = testcase.attrs;
  const relative = declared === undefined ? undefined : relativeTo(root, declared);
  const loadError = isLoadError(testcase, relative);
  return { file: relative ?? (loadError ? frames[0]?.file : undefined) ?? classname, loadError };
}

/** pytest's `line` is 0-based (`location[1]`), so +1; unverified against a real pytest. */
function lineOf(
  t: Element,
  frames: readonly Frame[],
  file: string,
  runner: RunnerName,
): number | undefined {
  const declared = Number(t.attrs['line'] ?? Number.NaN);
  if (Number.isInteger(declared)) {
    return runner === 'pytest' ? declared + 1 : declared;
  }
  return frames.find((frame) => frame.file === file)?.line;
}

function messageFor(result: Element, text: string, loadError: boolean): string {
  const attribute = result.attrs['message'] ?? '';
  return messageOf(attribute === '' || (loadError && text !== '') ? text : attribute);
}

type Context = { readonly root: string; readonly runner: RunnerName };

function toFailure(testcase: Element, result: Element, suites: string[], ctx: Context): Failure {
  const { root, runner } = ctx;
  const text = result.text.trim();
  const frames = parseFrames(text, root);
  const { file, loadError } = locate(testcase, frames, root);
  const { name = '', classname = '' } = testcase.attrs;
  const path = [...(suites.length > 0 ? suites : suitesFromClassname(classname, file)), name];
  const names = loadError
    ? { name: LOAD_NAME, title: '', fullName: '' }
    : { name: path.join(SUITE_SEPARATOR), title: name, fullName: path.join(' ') };
  return {
    ...names,
    file,
    line: lineOf(testcase, frames, file, runner),
    message: messageFor(result, text, loadError),
    frames: firstFrames(frames),
    loadError,
  };
}

function addCase(tally: Tally, testcase: Element, suites: string[], ctx: Context): void {
  const failed = testcase.children.find((child) => RESULT_TAGS.has(child.name));
  if (failed !== undefined) {
    tally.failed += 1;
    tally.failures.push(toFailure(testcase, failed, suites, ctx));
  } else if (testcase.children.some((child) => child.name === 'skipped')) {
    tally.skipped += 1;
  } else {
    tally.passed += 1;
  }
}

function walk(element: Element, suites: string[], tally: Tally, ctx: Context): void {
  for (const child of element.children) {
    if (child.name === 'testcase') {
      addCase(tally, child, suites, ctx);
    } else if (child.name === 'testsuite') {
      const name = child.attrs['name'] ?? '';
      walk(child, name === '' || name === GENERIC_SUITE ? suites : [...suites, name], tally, ctx);
    } else if (child.name === 'testsuites') {
      walk(child, suites, tally, ctx);
    }
  }
}

/**
 * Reads a JUnit report from `node --test` or pytest (`junit_family=xunit1`). `undefined` when the
 * text is not a complete report. An `<error>` counts as a failure.
 */
export function parseJunitReport(
  text: string,
  root: string,
  runner: RunnerName,
): Parsed | undefined {
  const document = parseXml(text);
  const hasSuite = document?.children.some(
    (child) => child.name === 'testsuites' || child.name === 'testsuite',
  );
  if (document === undefined || hasSuite !== true) {
    return undefined;
  }
  const tally: Tally = { failed: 0, passed: 0, skipped: 0, failures: [] };
  walk(document, [], tally, { root, runner });
  return tally;
}
