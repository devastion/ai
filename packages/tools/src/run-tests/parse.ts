// Test reports -> counts and failures: vitest's JSON reporter and pytest's JUnit XML.
import { isObject, list, num, parseJson, str } from '../json.ts';
export interface TestLocation {
  file: string;
  line: number;
  column?: number;
}

export interface TestFailure {
  /** The test file as the runner reported it (absolute for vitest, as pytest names it otherwise). */
  file: string;
  /** The test's full name, suites and classes first. */
  test: string;
  message: string;
  location?: TestLocation;
}

export interface TestReport {
  passed: number;
  failed: number;
  skipped: number;
  /** Test files that reported at least one test or failed to load. */
  files: number;
  failures: Array<TestFailure>;
}

const MAX_MESSAGE_CHARS = 600;
const MAX_MESSAGE_LINES = 12;
// ANSI escape sequences: the runners colour messages when they think a terminal is attached.
// oxlint-disable-next-line no-control-regex
const ANSI = /\u001B\[[0-9;]*[A-Za-z]/g;

/** The message without colours, cut before the first stack frame, and bounded in lines and characters. */
export function tidyMessage(raw: string): string {
  const lines: Array<string> = [];
  for (const line of raw.replaceAll(ANSI, '').split('\n')) {
    if (/^\s+at /.test(line)) {
      break;
    }
    lines.push(line.trimEnd());
  }
  const text = lines.slice(0, MAX_MESSAGE_LINES).join('\n').trim();
  return text.length > MAX_MESSAGE_CHARS
    ? `${text.slice(0, MAX_MESSAGE_CHARS)}…`
    : text;
}

/** The first stack frame inside `file`: "at <anything> (/path/file:4:40)" or "at /path/file:4:40". */
function frameIn(stack: string, file: string): TestLocation | undefined {
  const at = stack.indexOf(`${file}:`);
  if (at === -1) {
    return undefined;
  }
  const match = /^(\d+):(\d+)/.exec(stack.slice(at + file.length + 1));
  return match
    ? { file, line: Number(match[1]), column: Number(match[2]) }
    : undefined;
}

export function parseVitestJson(json: string): TestReport | undefined {
  const root = parseJson(json);
  if (!isObject(root) || !Array.isArray(root.testResults)) {
    return undefined;
  }
  const report: TestReport = {
    passed: num(root.numPassedTests),
    failed: num(root.numFailedTests),
    skipped: num(root.numPendingTests) + num(root.numTodoTests),
    files: 0,
    failures: [],
  };
  for (const result of root.testResults) {
    if (!isObject(result)) {
      continue;
    }
    report.files += 1;
    const file = str(result.name);
    const assertions = list(result.assertionResults);
    if (assertions.length === 0 && result.status === 'failed') {
      // The file failed to load (import error, syntax error): no test ran.
      report.failures.push({
        file,
        test: '(the test file failed to run)',
        message: tidyMessage(str(result.message)),
      });
      continue;
    }
    for (const assertion of assertions) {
      if (!isObject(assertion) || assertion.status !== 'failed') {
        continue;
      }
      const raw = list(assertion.failureMessages).map(str).join('\n');
      const declared = isObject(assertion.location)
        ? assertion.location
        : undefined;
      const location: TestLocation | undefined =
        frameIn(raw, file) ??
        (declared && num(declared.line) > 0
          ? {
              file,
              line: num(declared.line),
              column: num(declared.column),
            }
          : undefined);
      report.failures.push({
        file,
        test: str(assertion.fullName) || str(assertion.title),
        message: tidyMessage(raw),
        ...(location && { location }),
      });
    }
  }
  return report;
}

function decodeEntities(text: string): string {
  return text.replaceAll(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (_all, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default:
          return String.fromCodePoint(
            entity.startsWith('#x')
              ? Number.parseInt(entity.slice(2), 16)
              : Number(entity.slice(1)),
          );
      }
    },
  );
}

/** The attributes of an XML tag, by name (a name the tag lacks reads as undefined). */
function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
    out.set(match[1] ?? '', decodeEntities(match[2] ?? ''));
  }
  return out;
}

/** The test file from a JUnit classname: the module path up to the first class segment ("tests.test_a.TestX"). */
function fileOfClassname(classname: string): string {
  const parts: Array<string> = [];
  for (const part of classname.split('.')) {
    if (/^[A-Z]/.test(part)) {
      break;
    }
    parts.push(part);
  }
  return `${parts.join('/')}.py`;
}

const TESTCASE = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
const OUTCOME = /<(failure|error|skipped)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/;

export function parseJunitXml(xml: string): TestReport | undefined {
  if (!xml.includes('<testsuite')) {
    return undefined;
  }
  const report: TestReport = {
    passed: 0,
    failed: 0,
    skipped: 0,
    files: 0,
    failures: [],
  };
  const files = new Set<string>();
  for (const match of xml.matchAll(TESTCASE)) {
    const attrs = attributes(match[1] ?? '');
    const classname = attrs.get('classname') ?? '';
    const file = attrs.get('file') ?? fileOfClassname(classname);
    files.add(file);
    const outcome = OUTCOME.exec(match[2] ?? '');
    if (!outcome) {
      report.passed += 1;
      continue;
    }
    if (outcome[1] === 'skipped') {
      report.skipped += 1;
      continue;
    }
    report.failed += 1;
    const detail = attributes(outcome[2] ?? '');
    const body = decodeEntities(outcome[3] ?? '');
    // The traceback ends with "path/to/file.py:LINE: ErrorName": where the failure was raised.
    const frames = [...body.matchAll(/^(\S+\.py):(\d+): /gm)];
    const last = frames.at(-1);
    const className = classname.split('.').find((part) => /^[A-Z]/.test(part));
    const test = [className, attrs.get('name')].filter(Boolean).join('::');
    const declaredLine = Number(attrs.get('line'));
    report.failures.push({
      file,
      test,
      message: tidyMessage(detail.get('message') ?? body),
      ...(last
        ? { location: { file: last[1] ?? file, line: Number(last[2]) } }
        : Number.isInteger(declaredLine) && declaredLine > 0
          ? { location: { file, line: declaredLine } }
          : {}),
    });
  }
  report.files = files.size;
  return report;
}
