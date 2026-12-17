import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { documentArgs } from '../../../apps/pi/lib/document.ts';
import { qaCommand } from '../lib/command.ts';

const usage = `Usage: /test-matrix browser=chrome,safari role=admin,guest dark=on,off
Provide 2–8 distinct factors, each with 1–8 distinct values. Quote an entire factor if it contains spaces.`;

function matrix(args: string) {
  const factors = new Map<string, Array<string>>();
  for (const token of documentArgs(args)) {
    const [key, list, extra] = token.split('=');
    const values = list?.split(',').map((value) => value.trim());
    if (
      !key ||
      !/^[\w.-]+$/u.test(key) ||
      factors.has(key) ||
      extra !== undefined ||
      !values ||
      values.length > 8 ||
      values.some((value) => !value || value.includes('|')) ||
      values.length !== new Set(values).size
    ) {
      return usage;
    }
    factors.set(key, values);
  }
  if (factors.size < 2 || factors.size > 8) {
    return usage;
  }
  const columns = [...factors.values()];
  const missing = new Map<string, [number, number, string, string]>();
  function pair(i: number, a: string, j: number, b: string) {
    return JSON.stringify(i < j ? [i, a, j, b] : [j, b, i, a]);
  }
  columns.forEach((left, i) => {
    columns.forEach((right, j) => {
      if (j > i) {
        for (const a of left) {
          for (const b of right) {
            missing.set(pair(i, a, j, b), [i, j, a, b]);
          }
        }
      }
    });
  });
  const total = missing.size;
  const rows: Array<string> = [];

  for (const [i, j, a, b] of missing.values()) {
    const row = new Map([
      [i, a],
      [j, b],
    ]);
    columns.forEach((values, k) => {
      if (row.has(k)) {
        return;
      }
      let best = -1;
      let choice = '';
      for (const value of values) {
        let score = 0;
        for (const [index, chosen] of row) {
          if (missing.has(pair(index, chosen, k, value))) {
            score++;
          }
        }
        if (score > best) {
          choice = value;
          best = score;
        }
      }
      row.set(k, choice);
    });
    for (const [left, x] of row) {
      for (const [right, y] of row) {
        if (left < right) {
          missing.delete(pair(left, x, right, y));
        }
      }
    }
    rows.push(columns.map((_, k) => row.get(k)).join(' | '));
  }
  return [
    `${rows.length} scenarios · ${total} value pairs · not executed`,
    [...factors.keys()].join(' | '),
    ...rows,
  ].join('\n');
}

export default function testMatrix(pi: ExtensionAPI) {
  qaCommand(
    pi,
    'test-matrix',
    'Generate pairwise scenarios from name=value,value factors',
    matrix,
  );
}
