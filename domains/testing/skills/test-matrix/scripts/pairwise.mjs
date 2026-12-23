#!/usr/bin/env node
// Print a pairwise (all-pairs) scenario table as Markdown.
// Usage: node pairwise.mjs <name>=<value>,<value> <name>=<value>,<value> ...
// Every value of every factor appears beside every value of every other
// factor in at least one row. Rows are greedy, not a proven minimum.

const usage = `Usage: node pairwise.mjs <name>=<value>,<value> <name>=<value>,<value> ...
Give at least two factors, each with distinct, nonblank values.
Quote a factor whose values contain spaces: "os=Mac OS,Windows 11".`;

function parse(args) {
  const factors = new Map();
  for (const arg of args) {
    const at = arg.indexOf('=');
    const name = arg.slice(0, at).trim();
    const values = arg
      .slice(at + 1)
      .split(',')
      .map((value) => value.trim());
    if (
      at < 1 ||
      !name ||
      factors.has(name) ||
      values.some((value) => !value) ||
      new Set(values).size !== values.length
    ) {
      return undefined;
    }
    factors.set(name, values);
  }
  return factors.size >= 2 ? factors : undefined;
}

function pairwise(columns) {
  const key = (i, a, j, b) =>
    JSON.stringify(i < j ? [i, a, j, b] : [j, b, i, a]);
  const missing = new Map();
  columns.forEach((left, i) => {
    columns.forEach((right, j) => {
      if (j <= i) {
        return;
      }
      for (const a of left) {
        for (const b of right) {
          missing.set(key(i, a, j, b), [i, a, j, b]);
        }
      }
    });
  });
  const total = missing.size;
  const rows = [];
  while (missing.size) {
    const [i, a, j, b] = missing.values().next().value;
    const row = new Map([
      [i, a],
      [j, b],
    ]);
    columns.forEach((values, k) => {
      if (row.has(k)) {
        return;
      }
      let best = -1;
      let choice = values[0];
      for (const value of values) {
        let score = 0;
        for (const [index, chosen] of row) {
          if (missing.has(key(index, chosen, k, value))) {
            score++;
          }
        }
        if (score > best) {
          best = score;
          choice = value;
        }
      }
      row.set(k, choice);
    });
    for (const [left, x] of row) {
      for (const [right, y] of row) {
        if (left < right) {
          missing.delete(key(left, x, right, y));
        }
      }
    }
    rows.push(columns.map((_, k) => row.get(k)));
  }
  return { rows, total };
}

const cell = (text) => String(text).replaceAll('|', String.raw`\|`);
const line = (cells) => `| ${cells.map(cell).join(' | ')} |`;

const factors = parse(process.argv.slice(2));
if (!factors) {
  process.stderr.write(`${usage}\n`);
  process.exit(2);
}
const names = [...factors.keys()];
const { rows, total } = pairwise([...factors.values()]);
process.stdout.write(
  [
    `${rows.length} scenarios cover ${total} value pairs.`,
    '',
    line(['#', ...names]),
    line(['---', ...names.map(() => '---')]),
    ...rows.map((row, n) => line([n + 1, ...row])),
    '',
  ].join('\n'),
);
