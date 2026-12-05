// End to end: run-evals.ts → upstream evaluateSkills → PiProvider/PiJudgeProvider → fake-pi.
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FAKE_PI, makeSkillsRoot, TESTS_DIR, tempDir } from './helpers.ts';

const RUNNER = path.join(TESTS_DIR, '..', 'run-evals.ts');

function suite(): string {
  const root = makeSkillsRoot(['ts-node']);
  const skillDir = path.join(root, 'ts-node');
  mkdirSync(path.join(skillDir, 'evals', 'files'), { recursive: true });
  writeFileSync(path.join(skillDir, 'evals', 'files', 'a.ts'), 'export const a = 1;\n');
  writeFileSync(
    path.join(skillDir, 'evals', 'evals.json'),
    JSON.stringify({
      skill_name: 'ts-node',
      evals: [
        {
          id: 1,
          name: 'reads skill',
          prompt: 'Fix a.ts',
          files: ['evals/files/a.ts'],
          assertions: ['The agent says it is done'],
          tool_assertions: [{ type: 'tool-arg-contains', name: 'read', path: 'path', value: 'SKILL.md' }],
        },
      ],
    }),
  );
  return root;
}

function runRunner(args: readonly string[], env: Readonly<Record<string, string>> = {}): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', ...env },
    timeout: 60_000,
  });
}

describe('run-evals', () => {
  it('runs both modes through evaluateSkills and writes a report', () => {
    const root = suite();
    const workspace = tempDir('ws-');
    const recordDir = tempDir('rec-');
    const result = runRunner(
      ['--root', root, '--workspace', workspace, '--pi-bin', FAKE_PI, '--model', 't', '--judge-model', 'j'],
      { FAKE_PI_RECORD: path.join(recordDir, 'last.json') },
    );

    expect(result).toMatchObject({ status: 0 });
    expect(result.stderr).toMatch(/skill-evals: pi 1\.7\.0, agent-skills-eval 0\.1\.1/u);
    expect(result.stderr).toMatch(/report .*index\.html/u);

    const reportPath = /report (?<path>.*index\.html)/u.exec(result.stderr)?.groups?.['path'] ?? '';

    expect([existsSync(reportPath)]).toStrictEqual([true]);
    expect(readFileSync(reportPath, 'utf8')).toMatch(/pi 1\.7\.0 · t · extensions: none · agent dir: inherited/u);

    // iteration layout, single skill: <ws>/iteration-1/<eval>/<mode>/
    const evalDir = path.join(workspace, 'iteration-1', 'eval-reads-skill');

    expect(readdirSync(evalDir).toSorted()).toStrictEqual(['with_skill', 'without_skill']);

    const output = readFileSync(path.join(evalDir, 'with_skill', 'outputs', 'output.txt'), 'utf8');

    expect(output).toMatch(/^Done\. Bye\.\n\n---WORKSPACE CHANGES---\n\(no changes\)/u);
  }, 90_000);

  it('target errors give exit code 1 and are listed', () => {
    const result = runRunner(['--root', suite(), '--workspace', tempDir('ws-'), '--pi-bin', FAKE_PI], {
      FAKE_PI_ACTIONS: 'stderr:no credentials;exit:3',
    });

    expect(result).toMatchObject({ status: 1 });
    expect(result.stderr).toMatch(/2 run\(s\) errored/u);
    expect(result.stderr).toMatch(/pi exited 3: no credentials/u);
    expect(result.stderr).toMatch(/judge and target both use sonnet:high/u);
  }, 90_000);

  it('missing pi aborts before running', () => {
    const result = runRunner(['--root', suite(), '--pi-bin', '/nonexistent/pi']);

    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/cannot run "\/nonexistent\/pi --version"/u);
  }, 90_000);

  it('usage errors print the help', () => {
    const result = runRunner(['--pi-bin', FAKE_PI]);

    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--root is required/u);
    expect(result.stderr).toMatch(/Usage: node run-evals\.ts/u);
  }, 90_000);
});
