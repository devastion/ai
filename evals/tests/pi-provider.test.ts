/* oxlint-disable require-await -- integration scenarios against fake-pi: sync fs setup and inspection, several steps and assertions each, `?? ''` guards on optional recordings; promise-function-async and require-await conflict on withEnv callbacks */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { CompleteChatArgs, ProviderResult } from 'agent-skills-eval';
import { describe, expect, it } from 'vitest';

import { PiJudgeProvider } from '../src/pi-judge.ts';
import { DIFF_MARKER, PiProvider } from '../src/pi-provider.ts';
import type { PiProviderOptions } from '../src/pi-provider.ts';
import type { Recording } from './helpers.ts';
import { delay, FAKE_PI, fixture, isGone, makeSkillsRoot, readRecording, tempDir, withEnv } from './helpers.ts';

const SKILLS = makeSkillsRoot(['ts-node', 'python-uv']);
function system(name: string): string {
  return `<skill name="${name}">\n<description>d</description>\n<instructions>\nSECRET-SKILL-TEXT\n</instructions>\n</skill>`;
}

function provider(options: Partial<PiProviderOptions> = {}): PiProvider {
  return new PiProvider({ skillsRoot: SKILLS, model: 'test-model', piBin: FAKE_PI, ...options });
}

/** Runs completeChat against fake-pi; returns the result and what fake-pi saw (if it ran). */
async function run(
  args: CompleteChatArgs,
  options: Partial<PiProviderOptions> = {},
  env: Record<string, string> = {},
): Promise<{ result: ProviderResult; recording: Recording | undefined }> {
  const record = path.join(tempDir(), 'record.json');
  const result = await withEnv({ FAKE_PI_RECORD: record, ...env }, async () => provider(options).completeChat(args));
  return { result, recording: existsSync(record) ? readRecording(record) : undefined };
}

describe('pi-provider', () => {
  it('#1 without_skill: --no-skills and no --skill', async () => {
    const { result, recording } = await run({ user: 'hello' });
    expect(result.error).toBeUndefined();
    expect(recording?.argv).toContain('--no-skills');
    expect(recording?.argv).not.toContain('--skill');
  }, 30_000);

  it('#2 with_skill: loads the skill dir; skill text never reaches pi; prompt on stdin', async () => {
    const { result, recording } = await run({ system: system('ts-node'), user: '@file /cmd write it' });
    expect(result.error).toBeUndefined();
    const argv = recording?.argv ?? [];
    const i = argv.indexOf('--no-skills');
    expect(argv.slice(i, i + 3)).toStrictEqual(['--no-skills', '--skill', path.join(SKILLS, 'ts-node')]);
    expect(recording?.stdin).toBe('@file /cmd write it');
    expect(JSON.stringify(argv)).not.toContain('SECRET-SKILL-TEXT');
    expect(recording?.stdin).not.toContain('SECRET-SKILL-TEXT');
  }, 30_000);

  it('#3 unknown skill name: error, pi not spawned', async () => {
    const { result, recording } = await run({ system: system('nope'), user: 'x' });
    expect(result.error).toBe('PiProvider: cannot resolve skill from system message');
    expect(recording).toBeUndefined();
  }, 30_000);

  it('system message without a skill header: error, pi not spawned', async () => {
    const { result, recording } = await run({ system: 'You are helpful.', user: 'x' });
    expect(result.error ?? '').toMatch(/cannot resolve skill/u);
    expect(recording).toBeUndefined();
  }, 30_000);

  it('#4 complete(prompt): error, pi not spawned', async () => {
    const record = path.join(tempDir(), 'record.json');
    const result = await withEnv({ FAKE_PI_RECORD: record }, async () => provider().complete('x'));
    expect(result.error ?? '').toMatch(/requires completeChat/u);
    expect([existsSync(record)]).toStrictEqual([false]);
  }, 30_000);

  it('capabilities make upstream call completeChat with attachments', () => {
    expect(provider().capabilities).toStrictEqual({ systemRole: true, attachments: true, toolCalls: true });
  }, 30_000);

  it('#5 attachments exist in the workspace before pi starts', async () => {
    const { recording } = await run({
      user: 'x',
      attachments: [{ path: 'src/a.ts', content: 'export const a = 1;\n', kind: 'text' }],
    });
    expect(recording?.files).toStrictEqual({ 'src/a.ts': 'export const a = 1;\n' });
  }, 30_000);

  it('#6 escaping attachment path: error, pi not spawned', async () => {
    const { result, recording } = await run({
      user: 'x',
      attachments: [{ path: '../evil', content: 'x', kind: 'text' }],
    });
    expect(result.error ?? '').toMatch(/escapes the workspace/u);
    expect(recording).toBeUndefined();
  }, 30_000);

  it('#7 binary attachment: error naming the file', async () => {
    const { result } = await run({ user: 'x', attachments: [{ path: 'a.bin', content: '', kind: 'binary-skipped' }] });
    expect(result.error ?? '').toMatch(/a\.bin has kind "binary-skipped"/u);
  }, 30_000);

  it('#8 #9 #10 result mapping from the event stream', async () => {
    const { result } = await run({ user: 'x' }, { output: 'text' });
    expect(result.provider).toBe('pi');
    expect(result.model).toBe('test-model');
    expect(result.output).toBe('Done. Bye.');
    expect(result.toolCalls?.map((c) => c.function.name)).toStrictEqual(['read', 'edit']);
    // 50 + 80 + cacheRead 10
    expect(result.inputTokens).toBe(140);
    expect(result.outputTokens).toBe(12);
    expect(result.latencyMs).toBeGreaterThan(0);

    const usage = await run({ user: 'x' }, { output: 'text' }, { FAKE_PI_FIXTURE: fixture('usage') });
    expect(usage.result.inputTokens).toBe(125);
    expect(usage.result.outputTokens).toBe(7);
    expect(usage.result.costUsd).toBe(0.01);
  }, 30_000);

  it('#11 text+diff appends the workspace changes; text does not', async () => {
    // ";" separates fake-pi actions, so the new content has none.
    const actions = { FAKE_PI_ACTIONS: String.raw`write:src/a.ts=export const a = 2\n` };
    const attachments = [{ path: 'src/a.ts', content: 'export const a = 1;\n', kind: 'text' as const }];
    const withDiff = await run({ user: 'x', attachments }, {}, actions);
    expect([withDiff.result.output.startsWith(`Done. Bye.${DIFF_MARKER}`)]).toStrictEqual([true]);
    expect(withDiff.result.output).toMatch(/@@ -1 \+1 @@\n-export const a = 1;\n\+export const a = 2$/u);

    const textOnly = await run({ user: 'x', attachments }, { output: 'text' }, actions);
    expect(textOnly.result.output).toBe('Done. Bye.');
  }, 30_000);

  it('no changes are reported as such', async () => {
    const { result } = await run({ user: 'x' });
    expect(result.output).toBe(`Done. Bye.${DIFF_MARKER}(no changes)`);
  }, 30_000);

  it('#12 diff over maxDiffBytes is truncated', async () => {
    const big = 'y'.repeat(5000);
    const { result } = await run({ user: 'x' }, { maxDiffBytes: 1000 }, { FAKE_PI_ACTIONS: `write:big.txt=${big}` });
    expect(result.output).toMatch(/\[diff truncated: \d+ bytes omitted\]$/u);
    expect(Buffer.byteLength(result.output)).toBeLessThan(1200);
  }, 30_000);

  it('#13 stream error: error set, partial usage and tool calls kept', async () => {
    const { result } = await run({ user: 'x' }, {}, { FAKE_PI_FIXTURE: fixture('error') });
    expect(result.error ?? '').toMatch(/overloaded_error/u);
    expect(result.output).toBe('');
    expect(result.inputTokens).toBe(40);
    expect(result.toolCalls?.length).toBe(1);
  }, 30_000);

  it('#14 timeout kills pi and the processes it started', async () => {
    const pidFile = path.join(tempDir(), 'grandchild.pid');
    const { result } = await run(
      { user: 'x' },
      { timeoutMs: 500, killGraceMs: 200 },
      { FAKE_PI_ACTIONS: `grandchild:${pidFile};sleep:20000` },
    );
    expect(result.error).toBe('PiProvider: timed out after 1 s');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await delay(300);
    expect({ pid, gone: isGone(pid) }).toStrictEqual({ pid, gone: true });
  }, 30_000);

  it('background processes left by a finished run are cleaned up', async () => {
    const pidFile = path.join(tempDir(), 'grandchild.pid');
    const { result } = await run({ user: 'x' }, {}, { FAKE_PI_ACTIONS: `grandchild:${pidFile}` });
    expect(result.error).toBeUndefined();
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await delay(300);
    expect({ pid, gone: isGone(pid) }).toStrictEqual({ pid, gone: true });
  }, 30_000);

  it('#15 non-zero exit: error has the code and stderr tail', async () => {
    const { result } = await run(
      { user: 'x' },
      {},
      { FAKE_PI_ACTIONS: 'stderr:boom: bad model;exit:2', FAKE_PI_FIXTURE: fixture('usage') },
    );
    expect(result.error ?? '').toMatch(/^PiProvider: pi exited 2: .*boom: bad model/su);
  }, 30_000);

  it('missing pi binary: error, no throw', async () => {
    const { result } = await run({ user: 'x' }, { piBin: '/nonexistent/pi' });
    expect(result.error ?? '').toMatch(/failed to start pi: .*ENOENT/u);
  }, 30_000);

  it('non-JSON stdout line: error with the line', async () => {
    const bad = path.join(tempDir(), 'bad.jsonl');
    writeFileSync(bad, '{"type":"session"}\nWarning: something\n');
    const { result } = await run({ user: 'x' }, {}, { FAKE_PI_FIXTURE: bad });
    expect(result.error).toBe('PiProvider: non-JSON line on stdout: Warning: something');
  }, 30_000);

  it('#18 force invocation: stdin starts with /skill:<name>', async () => {
    const { recording } = await run({ system: system('python-uv'), user: 'go' }, { skillInvocation: 'force' });
    expect(recording?.stdin).toBe('/skill:python-uv go');
  }, 30_000);

  it('#19 ignored tools warn once per key', async () => {
    const warnings: string[] = [];
    const p = provider({
      warn: (m) => {
        warnings.push(m);
      },
    });
    const args: CompleteChatArgs = {
      user: 'x',
      tools: [{ type: 'function', function: { name: 'f' } }],
      toolChoice: 'auto',
      params: { temperature: 0, thinking: 'low' },
    };
    const record = path.join(tempDir(), 'record.json');
    await withEnv({ FAKE_PI_RECORD: record }, async () => {
      await p.completeChat(args);
      await p.completeChat(args);
    });
    expect(warnings).toStrictEqual([
      'PiProvider: ignoring tools; pi uses its own tools/params',
      'PiProvider: ignoring toolChoice; pi uses its own tools/params',
      'PiProvider: ignoring params.temperature; pi uses its own tools/params',
    ]);
    expect(readRecording(record).argv.slice(-2)).toStrictEqual(['--thinking', 'low']);
  }, 30_000);

  it('#20 workspace removed after the run; kept with keepWorkspaces', async () => {
    const removed = await run({ user: 'x' });
    expect([existsSync(removed.recording?.cwd ?? '')]).toStrictEqual([false]);
    const kept = await run({ user: 'x' }, { keepWorkspaces: true });
    expect([existsSync(kept.recording?.cwd ?? '')]).toStrictEqual([true]);
  }, 30_000);

  it('agentDir and extension paths are passed as absolute paths', async () => {
    const { recording } = await run({ user: 'x' }, { agentDir: 'rel/agent', extensions: ['rel/ext'] });
    expect(recording?.env.PI_CODING_AGENT_DIR).toBe(path.resolve('rel/agent'));
    expect(recording?.argv.slice(-3)).toStrictEqual(['--no-extensions', '-e', path.resolve('rel/ext')]);
  }, 30_000);

  it('duplicate skill names throw at construction', () => {
    const root = tempDir('skills-');
    for (const dir of ['x', 'y']) {
      mkdirSync(path.join(root, dir));
      writeFileSync(path.join(root, dir, 'SKILL.md'), '---\nname: a\ndescription: d\n---\n');
    }
    expect(() => new PiProvider({ skillsRoot: root, model: 'm' })).toThrow(/duplicate skill name "a"/u);
    // Filters passed through to discovery avoid the clash.
    expect(() => new PiProvider({ skillsRoot: root, model: 'm', exclude: ['y'] })).not.toThrow();
  }, 30_000);

  it('piJudgeProvider returns trimmed stdout and uses print mode', async () => {
    const out = path.join(tempDir(), 'judge.txt');
    writeFileSync(out, '\n{"assertion_results":[]}\n\n');
    const record = path.join(tempDir(), 'record.json');
    const judge = new PiJudgeProvider({ model: 'judge-model', piBin: FAKE_PI });
    const result = await withEnv({ FAKE_PI_FIXTURE: out, FAKE_PI_RECORD: record }, async () =>
      judge.complete('grade this'),
    );
    expect(result.output).toBe('{"assertion_results":[]}');
    expect(result.error).toBeUndefined();
    const recording = readRecording(record);
    expect(recording.argv.slice(0, 5)).toStrictEqual([
      '--print',
      '--no-session',
      '--no-tools',
      '--no-skills',
      '--no-extensions',
    ]);
    expect(recording.stdin).toBe('grade this');
  }, 30_000);

  it('piJudgeProvider non-zero exit is an error', async () => {
    const judge = new PiJudgeProvider({ model: 'm', piBin: FAKE_PI });
    const result = await withEnv({ FAKE_PI_ACTIONS: 'stderr:no auth;exit:1' }, async () => judge.complete('x'));
    expect(result.error ?? '').toMatch(/pi exited 1: no auth/u);
  }, 30_000);
});
