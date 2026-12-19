import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { denial } from '../lib/permissions.ts';
import type { ApprovalEntry } from '../lib/permissions.ts';

const prompt = vi.hoisted(() =>
  vi.fn<(...args: Array<unknown>) => Promise<unknown>>(),
);
vi.mock('../lib/ui/confirm-dialog.ts', () => ({ confirmOverlay: prompt }));

let cwd = '';
let outside = '';

function context(): ExtensionContext {
  // Only these fields are read on the approval path; the full context is not needed here.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return {
    cwd,
    hasUI: true,
    mode: 'tui',
    signal: undefined,
    isProjectTrusted: () => true,
  } as ExtensionContext;
}

function store() {
  const saved = new Map<string, ApprovalEntry>();
  return {
    saved,
    approvals: {
      has: (key: string) => saved.has(key),
      save: (key: string, entry: ApprovalEntry) => {
        saved.set(key, entry);
      },
    },
  };
}

const plain = (text: string) => text;

function bash(
  command: string,
  approvals?: ReturnType<typeof store>['approvals'],
  mask = plain,
) {
  return denial(
    'bash',
    { command },
    context(),
    undefined,
    mask,
    undefined,
    'off',
    'workspace',
    approvals,
  );
}

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'approvals-')));
  outside = realpathSync(mkdtempSync(join(tmpdir(), 'approvals-outside-')));
});

afterEach(() => {
  prompt.mockReset();
  rmSync(cwd, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe('session approvals', () => {
  test('Always skips the next identical prompt', async () => {
    prompt.mockResolvedValueOnce('always');
    const { saved, approvals } = store();
    expect(await bash('rm -rf build', approvals)).toBeUndefined();
    expect(await bash('rm -rf build', approvals)).toBeUndefined();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(prompt.mock.calls[0]?.[1]).toBe('Allow bash?');
    expect(prompt.mock.calls[0]?.[3]).toMatchObject({
      answers: [
        { value: 'deny' },
        { value: 'once' },
        {
          value: 'always',
          label: 'Always allow this command (this session)',
        },
      ],
    });
    expect(saved.size).toBe(1);
  });

  test('Allow once saves nothing', async () => {
    prompt.mockResolvedValueOnce('once').mockResolvedValueOnce('deny');
    const { saved, approvals } = store();
    expect(await bash('rm -rf build', approvals)).toBeUndefined();
    expect(saved.size).toBe(0);
    expect(await bash('rm -rf build', approvals)).toBe(
      'Blocked: permission was not approved. No action was taken.',
    );
  });

  test('a different command prompts again', async () => {
    prompt.mockResolvedValueOnce('always').mockResolvedValueOnce('deny');
    const { approvals } = store();
    await bash('rm -rf build', approvals);
    expect(await bash('rm -rf dist', approvals)).toBe(
      'Blocked: permission was not approved. No action was taken.',
    );
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  test('without approvals the prompt keeps two answers', async () => {
    prompt.mockResolvedValueOnce(true);
    expect(await bash('rm -rf build')).toBeUndefined();
    expect(prompt.mock.calls[0]?.[1]).toBe('Allow bash once?');
    expect(prompt.mock.calls[0]?.[3]).not.toHaveProperty('answers');
  });

  test('SSH keeps two answers even with approvals', async () => {
    prompt.mockResolvedValueOnce(true);
    const { saved, approvals } = store();
    const reason = await denial(
      'bash',
      { command: 'rm -rf build' },
      context(),
      { cwd: '/srv/app', home: '/home/user' },
      plain,
      undefined,
      'off',
      undefined,
      approvals,
    );
    expect(reason).toBeUndefined();
    expect(prompt.mock.calls[0]?.[1]).toBe('Allow SSH bash once?');
    expect(saved.size).toBe(0);
  });

  test('stores a hash and a masked preview only', async () => {
    prompt.mockResolvedValueOnce('always');
    const { saved, approvals } = store();
    await bash('rm -rf build', approvals, (text) =>
      text.replace('build', '[x]'),
    );
    expect([...saved.keys()][0]).toMatch(/^[0-9a-f]{64}$/u);
    expect([...saved.values()][0]).toEqual({
      tool: 'bash',
      preview: '"rm -rf [x]"',
      reason: 'Delete files or directories.',
    });
  });

  test('edit labels name the path', async () => {
    prompt.mockResolvedValueOnce('deny');
    const { approvals } = store();
    await denial(
      'edit',
      { path: join(outside, 'a.ts') },
      context(),
      undefined,
      plain,
      undefined,
      'off',
      undefined,
      approvals,
    );
    expect(prompt.mock.calls[0]?.[3]).toMatchObject({
      answers: [
        expect.anything(),
        expect.anything(),
        {
          value: 'always',
          label: expect.stringMatching(
            /^Always allow edits to .+ \(this session\)$/u,
          ),
        },
      ],
    });
  });
});
