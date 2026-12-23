import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('pairwise.mjs', import.meta.url));

function run(...args: Array<string>) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

function table(stdout: string) {
  const rows = stdout
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
  const [header = [], , ...body] = rows;
  return { header, body };
}

describe('pairwise.mjs', () => {
  it('prints a Markdown table whose rows cover every value pair', () => {
    const result = run(
      'browser=chrome,safari,firefox',
      'role=admin,guest',
      'dark=on,off',
      'locale=en,de,ja',
    );
    expect(result.status).toBe(0);
    const { header, body } = table(result.stdout);
    expect(header).toEqual(['#', 'browser', 'role', 'dark', 'locale']);
    const factors = [
      ['chrome', 'safari', 'firefox'],
      ['admin', 'guest'],
      ['on', 'off'],
      ['en', 'de', 'ja'],
    ];
    for (const [i, left] of factors.entries()) {
      for (const [j, right] of factors.entries()) {
        if (j <= i) {
          continue;
        }
        for (const a of left) {
          for (const b of right) {
            const covered = body.some(
              (row) => row[i + 1] === a && row[j + 1] === b,
            );
            expect(covered, `${a} with ${b}`).toBe(true);
          }
        }
      }
    }
    // 36 full combinations; pairwise needs far fewer (at least 3 x 3 = 9).
    expect(body.length).toBeGreaterThanOrEqual(9);
    expect(body.length).toBeLessThan(15);
    expect(result.stdout).toContain('value pairs');
  });

  it('rejects a single factor with usage on stderr', () => {
    const result = run('browser=chrome,safari');
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^Usage:/);
  });

  it('rejects duplicate values and malformed factors', () => {
    expect(run('a=1,1', 'b=x,y').status).toBe(2);
    expect(run('a', 'b=x,y').status).toBe(2);
    expect(run('a=1,', 'b=x,y').status).toBe(2);
  });

  it('keeps values that contain spaces or a pipe readable in the table', () => {
    const result = run('os=Mac OS,Windows 11', 'note=a|b,c');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Mac OS');
    expect(result.stdout).toContain(String.raw`a\|b`);
  });
});
