/* oxlint-disable vitest/padding-around-expect-groups, vitest/padding-around-all -- compact dispatch cases */
import { createFakePiCore } from '@devastion/pi-lib/testing';
import { CombinedAutocompleteProvider } from '@earendil-works/pi-tui';
import type { AutocompleteProvider } from '@earendil-works/pi-tui';
import { describe, expect, it, vi } from 'vitest';

import registerGit from '../index.ts';
import { buildCommitPrompt } from '../src/commit.ts';
import { workflowInstructions } from '../src/workflows.ts';
import type { WorkflowCommand } from '../src/workflows.ts';

function harness(mode = 'tui') {
  const core = createFakePiCore();
  const messages: Array<{ content: unknown; options: unknown }> = [];
  const notifications: Array<{ message: string; type: unknown }> = [];
  core.api.sendUserMessage = (content, options) => {
    messages.push({ content, options });
  };
  let provider: AutocompleteProvider = new CombinedAutocompleteProvider([{ name: 'help', description: 'Help' }], '.');
  const ctx = {
    mode,
    ui: {
      addAutocompleteProvider: (wrap: (current: AutocompleteProvider) => AutocompleteProvider) => {
        provider = wrap(provider);
      },
      notify: (message: string, type: unknown) => {
        notifications.push({ message, type });
      },
    },
  };
  registerGit(core.api);
  return { core, ctx, messages, notifications, getProvider: () => provider };
}

describe('git command registration', () => {
  it('transforms TUI commands with images and without registering handlers', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await expect(h.core.command('commit', '', h.ctx)).rejects.toThrow('no command');
    const images = [{ type: 'image', data: 'AA==', mimeType: 'image/png' }];
    const commit = await h.core.emit('input', { text: '/commit --mono hint', source: 'interactive', images }, h.ctx);
    expect(commit).toStrictEqual({ action: 'transform', text: buildCommitPrompt('--mono hint', 'tui'), images });
    const workflow = await h.core.emit('input', { text: '/pr raw', source: 'interactive', images }, h.ctx);
    expect(workflow).toStrictEqual({ action: 'transform', text: workflowInstructions('pr', 'raw'), images });
    expect(h.messages).toStrictEqual([]);
  });

  it('merges slash completions and delegates unrelated completions', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    const provider = h.getProvider();
    const options = { signal: new AbortController().signal };
    const suggestions = await provider.getSuggestions(['/'], 0, 1, options);
    expect(suggestions?.items.map((item) => item.value)).toStrictEqual(
      expect.arrayContaining(['help', 'commit', 'pr']),
    );
    const help = await provider.getSuggestions(['/help'], 0, 5, options);
    expect(help?.items).toStrictEqual([{ value: 'help', label: 'help', description: 'Help' }]);
    const commit = await provider.getSuggestions(['/com'], 0, 4, options);
    const item = commit?.items.find((entry) => entry.value === 'commit');
    expect(item).toBeDefined();
    if (!item || !commit) {
      throw new Error('Missing commit completion');
    }
    expect(provider.applyCompletion(['/com'], 0, 4, item, commit.prefix).lines).toStrictEqual(['/commit ']);
    const original = new CombinedAutocompleteProvider([{ name: 'help', description: 'Help' }], '.');
    const helpItem = help?.items[0];
    if (!helpItem) {
      throw new Error('Missing help completion');
    }
    expect(provider.applyCompletion(['/help'], 0, 5, helpItem, help.prefix)).toStrictEqual(
      original.applyCompletion(['/help'], 0, 5, helpItem, help.prefix),
    );
    await expect(provider.getSuggestions(['ordinary text'], 0, 13, options)).resolves.toStrictEqual(
      await original.getSuggestions(['ordinary text'], 0, 13, options),
    );
  });

  it.each(['print', 'json', 'rpc'])('transforms raw %s input without registering commands', async (mode) => {
    const h = harness(mode);
    await h.core.emit('session_start', {}, h.ctx);
    await expect(h.core.command('commit', '', h.ctx)).rejects.toThrow('no command');
    const commit = await h.core.emit('input', { text: '/commit  --mono hint  ', source: 'rpc' }, h.ctx);

    expect(commit).toStrictEqual({ action: 'transform', text: buildCommitPrompt(' --mono hint  ', mode) });
    const commands: WorkflowCommand[] = ['pr', 'triage', 'ci', 'ready', 'release-notes', 'resolve-conflicts'];
    for (const command of commands) {
      const result = await h.core.emit('input', { text: `/${command} raw <arg>`, source: 'rpc' }, h.ctx);

      expect(result).toStrictEqual({ action: 'transform', text: workflowInstructions(command, 'raw <arg>') });
    }
    expect(h.messages).toStrictEqual([]);
  });

  it('reports invalid flags to stderr and consumes input without a model call', async () => {
    const h = harness('print');
    const error = vi.spyOn(console, 'error').mockReturnValue();
    try {
      const result = await h.core.emit(
        'input',
        { text: '/commit --mono --atomic --unknown', source: 'interactive' },
        h.ctx,
      );

      expect(result).toStrictEqual({ action: 'handled' });
      expect(error).toHaveBeenCalledWith('/commit: Conflicting flags: --atomic and --mono');
      expect(h.messages).toStrictEqual([]);
    } finally {
      error.mockRestore();
    }
  });

  it.each(['tui', 'rpc'])('reports invalid %s input through the UI', async (mode) => {
    const h = harness(mode);
    const result = await h.core.emit('input', { text: '/commit --bad', source: 'rpc' }, h.ctx);

    expect(result).toStrictEqual({ action: 'handled' });
    expect(h.notifications).toStrictEqual([{ message: '/commit: Unknown flag: --bad', type: 'error' }]);
    expect(h.messages).toStrictEqual([]);
  });

  it.each(['tui', 'rpc'])('ignores unrelated and extension-origin %s input', async (mode) => {
    const h = harness(mode);
    for (const event of [
      { text: '/commitment', source: 'rpc' },
      { text: '/commit --mono', source: 'extension' },
      { text: 'hello /commit', source: 'rpc' },
    ]) {
      await expect(h.core.emit('input', event, h.ctx)).resolves.toStrictEqual({ action: 'continue' });
    }
  });
});
