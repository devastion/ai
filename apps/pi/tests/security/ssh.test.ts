import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { atomicWrite, remoteRevision } from '../../lib/ssh-transport.ts';

test('local simulation: SSH writes reject a changed revision, lost creation race, or held lock', ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'ssh-transaction-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'a file');
  const run = (script: string, args: Array<string>, input = '') =>
    spawnSync('bash', ['-c', script, 'bash', path, ...args], {
      env: { PATH: process.env.PATH },
      input,
      encoding: 'utf8',
      timeout: 3000,
    });
  const snapshot = () => run(remoteRevision, []).stdout.trim();
  const replace = (version: string, input: string) =>
    run(atomicWrite, [String(Buffer.byteLength(input)), version], input);
  const initial = snapshot();
  expect(initial).toBe('absent');
  const race = run(
    `ln(){ printf concurrent > "$target"; command ln "$@"; }\n${atomicWrite}`,
    ['4', initial],
    'late',
  );
  expect(race.status).not.toBe(0);
  expect(readFileSync(path, 'utf8')).toBe('concurrent');
  rmSync(path);
  expect(replace(initial, 'original').status).toBe(0);
  expect(replace(initial, 'too late').status).not.toBe(0);
  const revision = snapshot();
  expect(revision).toMatch(/^[a-f0-9]{64}$/u);
  expect(replace(revision, 'newer').status).toBe(0);
  expect(replace(revision, 'stale').status).not.toBe(0);
  mkdirSync(path + '.pi-write-lock');
  expect(replace(snapshot(), 'locked').status).not.toBe(0);
  expect(readFileSync(path, 'utf8')).toBe('newer');
});
