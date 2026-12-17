import { createHash } from 'node:crypto';

import sax from 'sax';

import { displayLabel } from '../../../apps/pi/lib/ui/index.ts';

type Case = {
  id: string;
  name: string;
  seconds?: number;
  status: 'passed' | 'skipped' | 'failure' | 'error';
  signature?: string;
};

export function junit(xml: string, mask: (text: string) => string) {
  const options = { xmlns: false, strictEntities: true };
  const parser = sax.parser(true, options);
  let seenRoot = false;
  const stack: Array<string> = [];
  const suites: Array<string> = [];
  let suiteLength = 0;
  const cases: Array<Case> = [];
  let current: Case | undefined;
  let message = '';
  let kind = '';
  function invalid(): never {
    throw new Error('Unsupported JUnit report');
  }
  function field(text = '') {
    if (text.length > 2000) {
      invalid();
    }
    return mask(displayLabel(text));
  }
  parser.onerror = invalid;
  parser.ondoctype = invalid;
  parser.onsgmldeclaration = invalid;
  parser.onopentag = (tag) => {
    if ('ns' in tag) {
      invalid();
    }
    const { name, attributes } = tag;
    const parent = stack.at(-1);
    if (
      stack.length >= 32 ||
      (!parent && (seenRoot || (name !== 'testsuite' && name !== 'testsuites')))
    ) {
      invalid();
    }
    seenRoot = true;
    stack.push(name);
    if (name === 'testsuite') {
      if (current) {
        invalid();
      }
      const suite = attributes.name ?? '';
      suiteLength += suite.length;
      if (suiteLength > 2000) {
        invalid();
      }
      suites.push(suite);
    } else if (name === 'testcase') {
      if (
        current ||
        parent !== 'testsuite' ||
        !attributes.name ||
        cases.length >= 10_000
      ) {
        invalid();
      }
      const path = [...suites, attributes.classname ?? '', attributes.name];
      const seconds = Number(attributes.time);
      current = {
        id: createHash('sha256').update(JSON.stringify(path)).digest('hex'),
        name: path.filter(Boolean).map(field).join(' › ').slice(-240),
        seconds: Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined,
        status:
          attributes.status === 'notrun' || attributes.result === 'skipped'
            ? 'skipped'
            : 'passed',
      };
    } else if (name === 'failure' || name === 'error' || name === 'skipped') {
      if (!current || parent !== 'testcase') {
        invalid();
      }
      if (
        current.status === 'error' ||
        (current.status === 'failure' && name !== 'error')
      ) {
        return;
      }
      current.status = name;
      kind = field(attributes.type).slice(0, 80);
      message = attributes.message ?? '';
    }
  };
  function body(text: string) {
    if (!message && (stack.at(-1) === 'failure' || stack.at(-1) === 'error')) {
      message = text.trim();
    }
  }
  parser.ontext = body;
  parser.oncdata = body;
  parser.onclosetag = (name) => {
    stack.pop();
    if (name === 'testsuite') {
      suiteLength -= suites.pop()?.length ?? 0;
    } else if (name === 'testcase' && current) {
      if (current.status === 'failure' || current.status === 'error') {
        const digest = createHash('sha256')
          .update(message.split(/\r?\n/u, 1)[0] ?? '')
          .digest('hex');
        current.signature = `${current.status} ${kind} #${digest.slice(0, 12)}`;
      }
      cases.push(current);
      current = undefined;
    }
  };
  parser.write(xml).close();
  if (!cases.length) {
    invalid();
  }
  return cases;
}

function section(title: string, lines: Array<string>, limit = 25) {
  return [
    `${title} (${lines.length})`,
    ...lines.slice(0, limit),
    ...(lines.length > limit ? [`… ${lines.length - limit} omitted`] : []),
  ];
}

export function summarize(cases: Array<Case>, failuresOnly = false) {
  const failures = cases.filter((item) => item.signature);
  const groups = Map.groupBy(failures, (item) => item.signature);
  const lines = section(
    'Failure signatures',
    [...groups].map(
      ([key, group]) =>
        `${key} ×${group.length} · ${group
          .slice(0, 3)
          .map((item) => item.name)
          .join(', ')}${group.length > 3 ? ' …' : ''}`,
    ),
  );
  if (failuresOnly) {
    return lines.join('\n');
  }
  const skipped = cases.filter((item) => item.status === 'skipped');
  const errors = failures.filter((item) => item.status === 'error').length;
  const slow = cases
    .filter((item) => item.seconds && item.status !== 'skipped')
    .sort((a, b) => Number(b.seconds) - Number(a.seconds));
  return [
    `${cases.length} cases · ${cases.length - skipped.length - failures.length} passed · ${failures.length - errors} failed · ${errors} ${errors === 1 ? 'error' : 'errors'} · ${skipped.length} skipped`,
    ...lines,
    ...section(
      'Skipped',
      skipped.map((item) => item.name),
      10,
    ),
    ...section(
      'Slowest timed cases',
      slow.slice(0, 5).map((item) => `${item.seconds}s · ${item.name}`),
    ),
  ].join('\n');
}

export function compare(before: Array<Case>, after: Array<Case>) {
  const baseline = Map.groupBy(before, (item) => item.id);
  const current = Map.groupBy(after, (item) => item.id);
  const added: Array<string> = [];
  const recurring: Array<string> = [];
  const resolved: Array<string> = [];
  const unknown: Array<string> = [];
  for (const id of new Set([...baseline.keys(), ...current.keys()])) {
    const older = baseline.get(id) ?? [];
    const newer = current.get(id) ?? [];
    const a = older[0];
    const b = newer[0];
    if (older.length > 1 || newer.length > 1) {
      unknown.push(`${a?.name ?? b?.name} · duplicate identity`);
    } else if (b?.signature) {
      if (a?.signature) {
        recurring.push(
          `${b.name}${a.signature === b.signature ? '' : ' · changed signature'}`,
        );
      } else {
        added.push(
          `${b.name}${a?.status === 'passed' ? '' : ' · no baseline pass'}`,
        );
      }
    } else if (a?.signature) {
      if (b?.status === 'passed') {
        resolved.push(a.name);
      } else {
        unknown.push(`${a.name} · ${b ? 'skipped' : 'missing'}`);
      }
    }
  }
  return [
    'Compared by suite, class and case name.',
    ...section('New failures', added),
    ...section('Recurring failures', recurring),
    ...section('Resolved in current report', resolved),
    ...section('Indeterminate', unknown),
  ].join('\n');
}
