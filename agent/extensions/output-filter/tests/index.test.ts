import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { createOutputFilter } from '../src/index.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'output-filter-test-'));
  dirs.push(dir);
  return dir;
}

async function cleanup(): Promise<void> {
  await Promise.all(
    dirs.splice(0).map(async (dir) => {
      await rm(dir, { recursive: true, force: true });
    }),
  );
}

const NOISE = Array.from({ length: 60 }, (_, i) => `npm WARN deprecated p${String(i)}@1.0.0: old`);

type Result = { content?: Array<{ type: string; text: string }>; structuredContent?: unknown } | undefined;

// oxlint-disable-next-line typescript/explicit-function-return-type -- the harness type is inferred
async function setup(config?: string) {
  const tmp = await tempDir();
  const configFile = join(tmp, 'output-filter.json');
  if (config !== undefined) {
    await writeFile(configFile, config);
  }
  const ui = createUiRecord();
  const core = createFakePiCore();
  createOutputFilter(core.api, { tmpDir: tmp, configPath: () => configFile, now: () => Date.now() });
  const ctx = { sessionManager: { getSessionId: () => 'sess' }, ui: recordingUi(ui) };
  await core.emit('session_start', { type: 'session_start' }, ctx);
  let n = 0;
  async function run(command: string, text: string, isError = false): Promise<Result> {
    n += 1;
    return (await core.emit(
      'tool_result',
      {
        type: 'tool_result',
        toolName: 'bash',
        toolCallId: `call-${String(n)}`,
        input: { command },
        content: [{ type: 'text', text }],
        isError,
        details: { fullOutputPath: '/x' },
      },
      ctx,
    )) as Result;
  }
  return { tmp, core, ctx, ui, run };
}

describe('output-filter', () => {
  afterEach(cleanup);

  it('filters noisy output, notes the file, and stores the original exactly', async () => {
    const { tmp, run } = await setup();
    const original = `${NOISE.join('\n')}\nnpm ERR! code E1\n`;
    const result = await run('npm install', original);
    const text = result?.content?.[0]?.text ?? '';
    expect(text).not.toContain('deprecated');
    expect(text).toContain('npm ERR! code E1');
    const path = join(tmp, 'pi-output-filter', 'sess', 'call-1.log');
    expect(text.slice(-(path.length + 1))).toBe(`${path}]`);
    expect(text).toContain('[output-filter: removed 60 lines (noise');
    await expect(readFile(path, 'utf8')).resolves.toBe(original);
  });

  it('filters a failed command and changes nothing but content', async () => {
    const { run } = await setup();
    const result = await run('npm install', `${NOISE.join('\n')}\nnpm ERR! x`, true);
    expect(Object.keys(result ?? {}).toSorted()).toStrictEqual(['content']);
  });

  it('passes data commands through', async () => {
    const { run } = await setup();
    await expect(run('cat package.json', NOISE.join('\n'))).resolves.toBeUndefined();
    await expect(run('cd app && git diff', NOISE.join('\n'))).resolves.toBeUndefined();
  });

  it('leaves output alone when the gain is below the minimum', async () => {
    const { run } = await setup();
    const text = `${'x'.repeat(2000)}\nnpm notice a\nnpm notice b\nnpm notice c\n`;
    await expect(run('npm install', text)).resolves.toBeUndefined();
  });

  it('ignores other tools', async () => {
    const { core, ctx } = await setup();
    const result = await core.emit(
      'tool_result',
      { toolName: 'read', toolCallId: 'r', input: {}, content: [{ type: 'text', text: NOISE.join('\n') }] },
      ctx,
    );
    expect(result).toBeUndefined();
  });

  it('turns off and on per session and shows statistics', async () => {
    const { core, ctx, ui, run } = await setup();
    await core.command('output-filter', 'off', ctx);
    await expect(run('npm i', NOISE.join('\n'))).resolves.toBeUndefined();
    await core.command('output-filter', 'on', ctx);
    await run('npm i', NOISE.join('\n'));
    await core.command('output-filter', '', ctx);
    const text = ui.notifications.at(-1)?.message ?? '';
    expect(text).toContain('output-filter: on');
    expect(text).toContain('removed this session: 59 lines');
    expect(text).toContain('60 ×');
  });

  it('honours config: disabled, extra passthrough, extra noise, invalid regex', async () => {
    const off = await setup('{"enabled": false}');
    await expect(off.run('npm i', NOISE.join('\n'))).resolves.toBeUndefined();

    const extra = await setup(
      JSON.stringify({
        noise: { add: ['^chatter', '('], replaceDefaults: true },
        passthrough: { add: ['mytool'] },
      }),
    );
    expect(extra.ui.notifications.at(-1)?.message).toContain('invalid regexes: "("');
    const chatter = Array.from({ length: 40 }, (_, i) => `chatter ${String(i)}`).join('\n');
    await expect(extra.run('mytool x', chatter)).resolves.toBeUndefined();
    const filtered = await extra.run('build', `${chatter}\n${NOISE.join('\n')}`);
    expect(filtered?.content?.[0]?.text).not.toContain('chatter');
    expect(filtered?.content?.[0]?.text).toContain('deprecated');
  });

  it('survives a broken config file with a warning', async () => {
    const { ui, run } = await setup('{nope');
    expect(ui.notifications.at(-1)?.message).toContain('using defaults');
    await expect(run('npm i', NOISE.join('\n'))).resolves.toBeDefined();
  });

  it('deletes its own old files at session start', async () => {
    const { tmp, core, ctx } = await setup();
    const dir = join(tmp, 'pi-output-filter', 'old');
    await mkdir(dir, { recursive: true });
    const oldFile = join(dir, 'a.log');
    const freshFile = join(dir, 'b.log');
    const foreign = join(dir, 'keep.txt');
    await Promise.all([writeFile(oldFile, 'x'), writeFile(freshFile, 'y'), writeFile(foreign, 'z')]);
    const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await Promise.all([utimes(oldFile, past, past), utimes(foreign, past, past)]);
    await core.emit('session_start', { type: 'session_start' }, ctx);
    const left = await readdir(dir);
    expect(left.toSorted()).toStrictEqual(['b.log', 'keep.txt']);
    await expect(readFile(freshFile, 'utf8')).resolves.toBe('y');
  });

  it('creates the tree and the file private', async () => {
    const { tmp, run } = await setup();
    await run('npm i', NOISE.join('\n'));
    const root = join(tmp, 'pi-output-filter');
    const modes = await Promise.all(
      [root, join(root, 'sess'), join(root, 'sess', 'call-1.log')].map(async (path) => {
        const info = await lstat(path);
        return info.mode.toString(8).slice(-3);
      }),
    );
    expect(modes).toStrictEqual(['700', '700', '600']);
  });

  it('refuses a symlinked root: output stays unfiltered, one warning', async () => {
    const { tmp, ui, run } = await setup();
    const elsewhere = await tempDir();
    await symlink(elsewhere, join(tmp, 'pi-output-filter'));
    await expect(run('npm i', NOISE.join('\n'))).resolves.toBeUndefined();
    await expect(run('npm i', NOISE.join('\n'))).resolves.toBeUndefined();
    const warnings = ui.notifications.filter((n) => n.message.includes('cannot save'));
    expect(warnings).toHaveLength(1);
    await expect(readdir(elsewhere)).resolves.toStrictEqual([]);
  });

  it('refuses a symlinked session directory', async () => {
    const { tmp, run } = await setup();
    const elsewhere = await tempDir();
    const root = join(tmp, 'pi-output-filter');
    await mkdir(root, { mode: 0o700 });
    await symlink(elsewhere, join(root, 'sess'));
    await expect(run('npm i', NOISE.join('\n'))).resolves.toBeUndefined();
    await expect(readdir(elsewhere)).resolves.toStrictEqual([]);
  });

  it('does not follow symlinks when pruning', async () => {
    const { tmp, core, ctx } = await setup();
    const elsewhere = await tempDir();
    const victim = join(elsewhere, 'victim.log');
    await writeFile(victim, 'x');
    const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await utimes(victim, past, past);
    const root = join(tmp, 'pi-output-filter');
    await mkdir(root, { mode: 0o700 });
    await symlink(elsewhere, join(root, 'linked'));
    await core.emit('session_start', { type: 'session_start' }, ctx);
    await expect(readFile(victim, 'utf8')).resolves.toBe('x');
  });

  it('maps dot names to a safe file name', async () => {
    const { tmp, core, ctx } = await setup();
    await core.emit(
      'tool_result',
      {
        toolName: 'bash',
        toolCallId: '..',
        input: { command: 'npm i' },
        content: [{ type: 'text', text: NOISE.join('\n') }],
        isError: false,
      },
      ctx,
    );
    await expect(readdir(join(tmp, 'pi-output-filter', 'sess'))).resolves.toStrictEqual(['_.log']);
  });
});
