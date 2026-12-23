import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { expect, test, vi } from 'vitest';

import { agentVersion } from './agent.ts';
import { improveEval } from './improve.ts';
import { collectSuites, live, PlanChanged, prepareRun } from './live.ts';
import type { LiveOptions } from './options.ts';
import { qualityEval } from './quality.ts';
import type { QualityResult } from './quality.ts';
import { reportFiles, triggerSections } from './report.ts';
import type { Report } from './report.ts';
import { stageSkills } from './stage.ts';

vi.mock(import('./agent.ts'), async (original) => ({
  ...(await original()),
  agentVersion: vi.fn(),
}));

test('approval covers instructions, references and assets in the actual worker snapshot', async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'approval-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const name = 'sample';
  const options: LiveOptions = {
    command: 'run',
    model: 'test/offline',
    component: undefined,
    suites: [
      {
        skill: { name, dir },
        cases: [{ id: 1, prompt: 'a', expected_output: 'b' }],
      },
    ],
  };
  const instructions =
    '---\nname: sample\ndescription: Check a sample.\n---\n\nRead this.\n';
  writeFileSync(join(dir, 'SKILL.md'), instructions);
  mkdirSync(join(dir, 'references'));
  mkdirSync(join(dir, 'assets'));
  const { approval } = prepareRun(options);
  expect(prepareRun(options).approval).toBe(approval);
  for (const path of [
    'references/example.md',
    'assets/example.csv',
    'SKILL.md',
  ]) {
    writeFileSync(join(dir, path), instructions + 'changed');
    await expect(
      live(options, undefined, {
        approval,
        progress: vi.fn(),
        report: vi.fn(),
      }),
    ).rejects.toThrow(PlanChanged);
    if (path !== 'SKILL.md') {
      rmSync(join(dir, path));
    }
  }
  expect(agentVersion).not.toHaveBeenCalled();
});

test('keeps completed and partial suites in input order after rejection', async () => {
  const results: Array<number> = [];
  const barrier = Promise.withResolvers<void>();
  await expect(
    collectSuites([1, 2], results, async (item, group) => {
      if (item === 1) {
        await barrier.promise;
      }
      group.push(item);
      if (item === 2) {
        barrier.resolve();
        throw new Error('interrupted');
      }
    }),
  ).rejects.toThrow('interrupted');
  expect(results).toEqual([1, 2]);
});

test('large reports keep complete evidence separately and retain scoring metadata', () => {
  const answer = 'evidence'.repeat(1000);
  const { summary, sections } = triggerSections(
    [
      {
        skill: 'sample',
        case: { query: 'check', should_trigger: true },
        repetitions: 1,
        attempts: [
          {
            selected: ['sample'],
            outcome: { status: 'ok', answer, reads: [], durationMs: 10 },
          },
        ],
      },
    ],
    1,
  );
  const report: Report = {
    command: 'triggers',
    model: 'test/offline',
    status: 'complete',
    version: 1,
    startedAt: new Date().toISOString(),
    settings: {},
    summary,
    sections,
  };
  const { results, full } = reportFiles(report, 2048);
  expect(full).toBe(reportFiles(report).results);
  expect(full).toContain(answer);
  expect(Buffer.byteLength(results)).toBeLessThanOrEqual(2048);
  expect(results).toContain('results.full.json');
  expect(results).toContain('"selected":["sample"]');
  expect(results).not.toContain(answer);
  const fallback = reportFiles(
    { ...report, settings: { large: answer } },
    2048,
  );
  expect(fallback.status).toBe('incomplete');
  expect(fallback.results).toContain('Summary only');
  expect(fallback.results).toContain('"status":"incomplete"');
  expect(Buffer.byteLength(fallback.results)).toBeLessThanOrEqual(2048);
});

test('a rejected solver waits for its peer and preserves the answer', async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'pair-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'SKILL.md'),
    '---\nname: sample\ndescription: Check a sample.\n---\n\nRead this.\n',
  );
  const skill = { name: 'sample', dir };
  const workspace = stageSkills([skill]);
  onTestFinished(workspace.close);
  const results: Array<QualityResult> = [];
  const pair = qualityEval(
    workspace,
    async (_role, _prompt, input) => {
      if (input.instruction) {
        throw new Error('solver error');
      }
      await setImmediate();
      return { status: 'ok', answer: 'retained', durationMs: 1, reads: [] };
    },
    { skill, cases: [{ id: 1, prompt: 'a', expected_output: 'b' }] },
    results,
    new AbortController().signal,
  );
  await expect(pair).rejects.toThrow('solver error');
  expect(results[0]).toMatchObject({
    withoutSkill: { answer: 'retained' },
    withSkill: { status: 'error' },
  });
});

test('improvement failures keep completed attempts and do not recommend unverified changes', async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'improve-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'SKILL.md'),
    '---\nname: sample\ndescription: Check a sample.\n---\n\nRead this.\n',
  );
  const workspace = stageSkills([{ name: 'sample', dir }]);
  onTestFinished(workspace.close);
  const partial = vi.fn();
  const result = improveEval(
    workspace,
    async (_role, query) => {
      if (query === 'fail') {
        throw new Error('runner error');
      }
      return { status: 'ok', answer: 'retained', durationMs: 1, reads: [] };
    },
    {
      skill: 'sample',
      cases: [
        { query: 'pass', should_trigger: true },
        { query: 'fail', should_trigger: false },
      ],
      seed: 1,
      repetitions: 1,
      iterations: 1,
      signal: new AbortController().signal,
    },
    partial,
  );
  await expect(result).rejects.toThrow('runner error');
  expect(partial).toHaveBeenCalledWith(
    expect.objectContaining({
      recommendation: 'Check a sample.',
      training: [
        expect.objectContaining({
          results: [
            expect.objectContaining({
              case: { query: 'pass', should_trigger: true },
            }),
          ],
        }),
      ],
    }),
  );
});
