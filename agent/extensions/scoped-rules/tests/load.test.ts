import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { realDeps } from '../src/deps.ts';
import { loadRules } from '../src/load.ts';

const SQL = '---\ndescription: SQL rules\nglobs: ["migrations/**", "**/*.sql"]\n---\n- be reversible\n';

let root = '';
let globalDir = '';
let projectDir = '';

function put(dir: string, file: string, content: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), content);
}

describe('loadRules', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'scoped-rules-'));
    globalDir = join(root, 'global');
    projectDir = join(root, 'project');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('parses description, globs and body', () => {
    put(globalDir, 'sql.md', SQL);
    const { rules, warnings } = loadRules(realDeps.fs, { globalDir });

    expect(warnings).toStrictEqual([]);
    expect(rules).toStrictEqual([
      {
        file: 'sql.md',
        source: 'global',
        description: 'SQL rules',
        globs: ['migrations/**', '**/*.sql'],
        body: '- be reversible',
      },
    ]);
  });

  it('accepts a single glob string and ignores other extensions', () => {
    put(globalDir, 'a.md', '---\ndescription: d\nglobs: "src/**"\n---\nbody');
    put(globalDir, 'notes.txt', 'x');
    const { rules } = loadRules(realDeps.fs, { globalDir });

    expect(rules.map((rule) => [rule.file, rule.globs])).toStrictEqual([['a.md', ['src/**']]]);
  });

  it('lets a project rule replace the global rule with the same file name', () => {
    put(globalDir, 'sql.md', SQL);
    put(globalDir, 'other.md', '---\ndescription: o\nglobs: ["o/**"]\n---\no');
    put(projectDir, 'sql.md', '---\ndescription: project sql\nglobs: ["db/**"]\n---\nproject');
    const { rules } = loadRules(realDeps.fs, { globalDir, projectDir });

    expect(rules.map((rule) => [rule.file, rule.source, rule.body])).toStrictEqual([
      ['other.md', 'global', 'o'],
      ['sql.md', 'project', 'project'],
    ]);
  });

  it('does not read project rules without a project dir', () => {
    put(projectDir, 'sql.md', SQL);

    expect(loadRules(realDeps.fs, { globalDir }).rules).toStrictEqual([]);
  });

  it('returns nothing, without a warning, when the directories are missing', () => {
    expect(loadRules(realDeps.fs, { globalDir, projectDir })).toStrictEqual({
      rules: [],
      skipped: [],
      warnings: [],
    });
  });

  it('truncates a rule over 4 KB with one warning', () => {
    put(globalDir, 'big.md', `---\ndescription: big\nglobs: ["**"]\n---\n${'x'.repeat(5000)}`);
    const { rules, warnings } = loadRules(realDeps.fs, { globalDir });

    expect(rules[0]?.body.length).toBe(4096);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('big.md');
  });

  it('skips a rule without description with one warning', () => {
    put(globalDir, 'bad.md', '---\nglobs: ["**"]\n---\nbody');
    put(globalDir, 'ok.md', SQL);
    const { rules, skipped } = loadRules(realDeps.fs, { globalDir });

    expect(rules.map((rule) => rule.file)).toStrictEqual(['ok.md']);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toContain('bad.md');
    expect(skipped[0]).toContain('missing description');
  });

  it('skips a rule with missing or invalid globs', () => {
    put(globalDir, 'none.md', '---\ndescription: d\n---\nbody');
    put(globalDir, 'num.md', '---\ndescription: d\nglobs: [1]\n---\nbody');
    const { rules, skipped } = loadRules(realDeps.fs, { globalDir });

    expect(rules).toStrictEqual([]);
    expect(skipped).toHaveLength(2);
  });

  it('skips a file with invalid frontmatter instead of throwing', () => {
    put(globalDir, 'broken.md', '---\ndescription: [unclosed\n---\nbody');
    const { rules, skipped } = loadRules(realDeps.fs, { globalDir });

    expect(rules).toStrictEqual([]);
    expect(skipped).toHaveLength(1);
  });

  it('skips a rule whose file name or glob has a quote', () => {
    put(globalDir, 'q"x.md', SQL);
    put(globalDir, 'g.md', "---\ndescription: d\nglobs: ['a\"b']\n---\nbody");
    const { rules, skipped } = loadRules(realDeps.fs, { globalDir });

    expect(rules).toStrictEqual([]);
    expect(skipped).toHaveLength(2);
  });

  it('ends a truncated body with a marker inside the 4 KB', () => {
    put(globalDir, 'big.md', `---\ndescription: big\nglobs: ["**"]\n---\n${'x'.repeat(5000)}`);
    const body = loadRules(realDeps.fs, { globalDir }).rules[0]?.body ?? '';

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(4096);
    expect(body.slice(-11)).toBe('[truncated]');
  });
});
