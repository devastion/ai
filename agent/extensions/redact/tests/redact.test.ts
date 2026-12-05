import { describe, expect, it } from 'vitest';

import { PATTERNS } from '../src/patterns.ts';
import { createMatcher, replace } from '../src/redact.ts';

const GH = `ghp_${'a1B2c3D4e5'.repeat(3)}abcdef`;
const PEM = [
  '-----BEGIN RSA PRIVATE KEY-----',
  'MIIEowIBAAKCAQEAfakefakefakefake+/=',
  'ZmFrZWZha2VmYWtl',
  '-----END RSA PRIVATE KEY-----',
].join('\n');
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlZmFrZQ';

function run(text: string, secrets: Array<{ value: string; kind: string }> = [], allow: string[] = []): string {
  return replace(text, createMatcher(secrets, PATTERNS, allow)).text;
}

describe('replace', () => {
  it('replaces an env value with its name', () => {
    const out = run(`GITHUB_TOKEN=${GH}`, [{ value: GH, kind: 'env:GITHUB_TOKEN' }]);

    expect(out).toBe('GITHUB_TOKEN=[REDACTED:env:GITHUB_TOKEN]');
  });

  it('replaces a dotenv value', () => {
    const out = run('connect failed with s3cr3t-value-xyz', [{ value: 's3cr3t-value-xyz', kind: 'dotenv:DB_PASS' }]);

    expect(out).toBe('connect failed with [REDACTED:dotenv:DB_PASS]');
  });

  it('replaces only the password in a url', () => {
    expect(run('postgres://app:hunter22pw@db/x')).toBe('postgres://app:[REDACTED:url-password]@db/x');
  });

  it('replaces a whole PEM block', () => {
    expect(run(`before\n${PEM}\nafter`)).toBe('before\n[REDACTED:private-key]\nafter');
  });

  it('replaces a jwt', () => {
    expect(run(`body: ${JWT}`)).toBe('body: [REDACTED:jwt]');
  });

  it('replaces other token formats', () => {
    expect(run('k=AKIAA1B2C3D4E5F6G7H8')).toBe('k=[REDACTED:aws-key-id]');
    expect(run(`sk-ant-${'x'.repeat(30)}`)).toBe('[REDACTED:anthropic-key]');
    expect(run(`sk-proj-${'y'.repeat(30)}`)).toBe('[REDACTED:openai-key]');
    expect(run(`xoxb-${'1'.repeat(12)}`)).toBe('[REDACTED:slack-token]');
    expect(run(`npm_${'z'.repeat(36)}`)).toBe('[REDACTED:npm-token]');
  });

  it('prefers the longest literal', () => {
    const out = run('v=abcdefgh12345678', [
      { value: 'abcdefgh', kind: 'env:SHORT' },
      { value: 'abcdefgh12345678', kind: 'env:LONG' },
    ]);

    expect(out).toBe('v=[REDACTED:env:LONG]');
  });

  it('matches literals as text, not regexes', () => {
    expect(run('a+b.c*d(e)', [{ value: 'a+b.c*d(e)', kind: 'env:X' }])).toBe('[REDACTED:env:X]');
    expect(run('aab.c*d(e)', [{ value: 'a+b.c*d(e)', kind: 'env:X' }])).toBe('aab.c*d(e)');
  });

  it('never redacts an allowed value', () => {
    expect(run(`k=${GH}`, [{ value: GH, kind: 'env:X' }], [GH])).toBe(`k=${GH}`);
  });

  it('is idempotent and counts by kind', () => {
    const matcher = createMatcher([], PATTERNS, []);
    const first = replace(`${GH} ${GH}`, matcher);

    expect(first.counts.get('github-token')).toBe(2);
    expect(replace(first.text, matcher).text).toStrictEqual(first.text);
  });

  it('leaves text without secrets alone', () => {
    expect(run('hello world')).toBe('hello world');
  });
});
