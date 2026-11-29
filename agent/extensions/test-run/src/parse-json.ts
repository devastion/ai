/* oxlint-disable eslint/no-param-reassign -- the tally is an accumulator that the helpers below fill */
import { isRecord } from '@devastion/pi-lib';

import { firstFrames, messageOf, parseFrames, relativeTo } from './frames.ts';
import { SUITE_SEPARATOR } from './types.ts';
import type { Failure, Parsed } from './types.ts';

const SKIPPED = new Set(['pending', 'skipped', 'todo', 'disabled']);

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function locationLine(assertion: Record<string, unknown>): number | undefined {
  const { location } = assertion;
  return isRecord(location) && typeof location['line'] === 'number' ? location['line'] : undefined;
}

function toFailure(assertion: Record<string, unknown>, file: string, root: string): Failure {
  const messages = strings(assertion['failureMessages']);
  const text = messages.join('\n');
  const frames = parseFrames(text, root);
  const title = typeof assertion['title'] === 'string' ? assertion['title'] : '';
  const ancestors = strings(assertion['ancestorTitles']);
  const fullName =
    typeof assertion['fullName'] === 'string'
      ? assertion['fullName']
      : [...ancestors, title].join(' ');
  return {
    file,
    line: locationLine(assertion) ?? frames.find((frame) => frame.file === file)?.line,
    name: [...ancestors, title].join(SUITE_SEPARATOR),
    title,
    fullName,
    message: messageOf(messages[0] ?? ''),
    frames: firstFrames(frames),
    loadError: false,
  };
}

function loadFailure(result: Record<string, unknown>, file: string, root: string): Failure {
  const text = typeof result['message'] === 'string' ? result['message'] : '';
  return {
    file,
    line: undefined,
    name: 'file failed to load',
    title: '',
    fullName: '',
    message: messageOf(text),
    frames: firstFrames(parseFrames(text, root)),
    loadError: true,
  };
}

type Tally = { failed: number; passed: number; skipped: number; failures: Failure[] };

function addFile(tally: Tally, result: Record<string, unknown>, root: string): void {
  const file = relativeTo(root, typeof result['name'] === 'string' ? result['name'] : '');
  const assertions = Array.isArray(result['assertionResults']) ? result['assertionResults'] : [];
  if (assertions.length === 0 && result['status'] === 'failed') {
    tally.failed += 1;
    tally.failures.push(loadFailure(result, file, root));
    return;
  }
  for (const assertion of assertions) {
    if (isRecord(assertion)) {
      const { status } = assertion;
      if (status === 'failed') {
        tally.failed += 1;
        tally.failures.push(toFailure(assertion, file, root));
      } else if (typeof status === 'string' && SKIPPED.has(status)) {
        tally.skipped += 1;
      } else {
        tally.passed += 1;
      }
    }
  }
}

/**
 * Reads the `--json` report of vitest or jest. `undefined` when the text is not that report, which
 * covers a file that was cut off by a kill.
 */
export function parseJsonReport(text: string, root: string): Parsed | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || !Array.isArray(value['testResults'])) {
    return undefined;
  }
  const tally: Tally = { failed: 0, passed: 0, skipped: 0, failures: [] };
  for (const result of value['testResults']) {
    if (isRecord(result)) {
      addFile(tally, result, root);
    }
  }
  return tally;
}
