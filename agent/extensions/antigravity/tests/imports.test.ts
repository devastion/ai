import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const ALLOWED = new Set(['', '/models', '/oauth', '/providers/all']);
const IMPORT = /from\s+'@earendil-works\/pi-ai(?<sub>[^']*)'/gu;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe('antigravity pi-ai imports', () => {
  it('imports only the root, /models, /oauth and /providers/all of pi-ai', () => {
    const bad: string[] = [];
    for (const file of files(ROOT).filter((path) => path.endsWith('.ts'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
        const sub = match.groups?.['sub'] ?? '';
        if (!ALLOWED.has(sub)) {
          bad.push(`${file.slice(ROOT.length + 1)}: pi-ai${sub}`);
        }
      }
    }
    expect(bad).toStrictEqual([]);
  });

  it('the check itself sees the imports (guards against a regex that matches nothing)', () => {
    const text = readFileSync(join(ROOT, 'src', 'provider.ts'), 'utf8');
    expect([...text.matchAll(IMPORT)].length).toBeGreaterThan(0);
  });
});
