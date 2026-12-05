import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';

import { buildCommitPrompt, parseCommitArgs } from '../src/commit.ts';
import fakeProvider from './fake-provider.ts';

describe('commit arguments', () => {
  it('parses options and a hint in any order', () => {
    expect(parseCommitArgs('explain --atomic this --conventional --approved --atomic')).toStrictEqual({
      ok: true,
      options: { strategy: 'atomic', style: 'conventional', approved: true, hint: 'explain this' },
    });
    expect(parseCommitArgs('--mono --imperative')).toStrictEqual({
      ok: true,
      options: { strategy: 'mono', style: 'imperative', approved: false, hint: '' },
    });
  });

  it('rejects conflicts and the first unknown flag deterministically', () => {
    expect(parseCommitArgs('--mono --atomic')).toStrictEqual({
      ok: false,
      error: 'Conflicting flags: --atomic and --mono',
    });
    expect(parseCommitArgs('--imperative --conventional')).toStrictEqual({
      ok: false,
      error: 'Conflicting flags: --conventional and --imperative',
    });
    expect(parseCommitArgs('--wat --nope')).toStrictEqual({ ok: false, error: 'Unknown flag: --wat' });
    expect(buildCommitPrompt('--wat', 'tui')).toContain('Do not perform any operations');
  });
});

describe('fake provider', () => {
  it('distinguishes the current commit prompt from unrelated input', async () => {
    const registerProvider = vi.fn<ExtensionAPI['registerProvider']>();
    fakeProvider({ registerProvider } as unknown as ExtensionAPI);
    const config = registerProvider.mock.calls[0]?.[1];
    const streamSimple = config?.streamSimple;

    expect(streamSimple).toBeDefined();

    if (!streamSimple) {
      throw new Error('Fake provider has no stream');
    }
    const model = { api: 'git-probe-api', provider: 'git-probe', id: 'fake' } as Parameters<typeof streamSimple>[0];
    for (const [input, expected] of [
      [buildCommitPrompt('', 'rpc'), 'FAKE_COMMIT_RECEIVED'],
      ['An unrelated request', 'FAKE_OTHER'],
    ] as const) {
      const result = await streamSimple(model, {
        messages: [{ role: 'user', content: input, timestamp: 0 }],
      } as unknown as Parameters<typeof streamSimple>[1]).result();

      expect(result.content).toStrictEqual([{ type: 'text', text: expected }]);
    }
  });
});

describe('commit instructions', () => {
  it('requests the missing strategy in TUI, but infers style from history', () => {
    const prompt = buildCommitPrompt('', 'tui');

    expect(prompt).toContain('Ask the user to select atomic or mono');
    expect(prompt).toContain('Infer conventional or imperative message style from repository commit history');
    expect(prompt).toContain('use imperative if history is insufficient');
    expect(prompt).toContain('Do not ask the user to choose a style');
    expect(prompt).toContain('This implementation can only draft a plan');
  });

  it('honors supplied choices and pre-approval', () => {
    const prompt = buildCommitPrompt('--mono --imperative --approved', 'tui');

    expect(prompt).toContain('Use mono strategy');
    expect(prompt).toContain('Use imperative message style');
    expect(prompt).toContain('Do not seek approval to execute');
    expect(prompt).not.toContain('Ask the user to select');
    expect(prompt).not.toContain('Infer conventional or imperative');
  });

  it('automatically selects a strategy outside TUI', () => {
    const prompt = buildCommitPrompt('', 'rpc');

    expect(prompt).toContain('Automatically choose atomic or mono');
    expect(prompt).toContain('Infer conventional or imperative message style from repository commit history');
    expect(prompt).toContain('use imperative if history is insufficient');
    expect(prompt).toContain('Do not seek approval to execute');
  });

  it('requires staged-only verified snapshots, guarded operations and safe failure handling', () => {
    const prompt = buildCommitPrompt('my hint', 'tui');
    for (const requirement of [
      'normal guarded tools',
      'staged additions',
      'partially staged files',
      'Never read staged content from the working tree',
      'isolated temporary indexes',
      'final tree equals the original index tree',
      'Aim for a 50-character subject',
      'word-wrap the body at 72 characters',
      'footer only if appropriate',
      'at most 72 characters',
      'Do not execute git commit',
      'update refs',
      'execution is unavailable',
      '"my hint"',
    ]) {
      expect(prompt).toContain(requirement);
    }
  });
});
