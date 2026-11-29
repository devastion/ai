import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('summarize-log.sh', import.meta.url));

function run(pattern: string, log: string): SpawnSyncReturns<string> {
  return spawnSync('bash', [script, '-p', pattern, '-C', '0', log], { encoding: 'utf8' });
}

test('summarize-log distinguishes matches, no matches, and invalid regex', () => {
  const dir = mkdtempSync(join(tmpdir(), 'summarize-log-test-'));
  try {
    const log = join(dir, 'app.log');
    writeFileSync(log, 'started\nERROR request failed\nfinished\n');
    const match = run('error', log);
    assert.equal(match.status, 0);
    assert.match(match.stdout, /1 matching \/error\/i/u);
    assert.match(match.stdout, /first match at line 2/u);

    const noMatch = run('not-present', log);
    assert.equal(noMatch.status, 1);
    assert.match(noMatch.stdout, /0 matching \/not-present\/i/u);
    assert.match(noMatch.stdout, /no line matches the pattern/u);

    const invalid = run('[', log);
    assert.equal(invalid.status, 2);
    assert.match(invalid.stderr, /summarize-log\.sh: grep failed/u);
    assert.doesNotMatch(invalid.stdout, /no line matches the pattern/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
