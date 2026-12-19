import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { extensionPath } from '@devastion/resources/discovery';
import { asRecord } from '@devastion/shared/json';
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { expect, test, vi } from 'vitest';

import { playbookReview } from '../../lib/events.ts';

test('dispatches /verify to the verifier with a read-only brief', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'pi-playbook-test-'));
  try {
    const agentDir = join(cwd, 'agent');
    const settingsManager = SettingsManager.inMemory({ cacheWarming: 'off' });
    const requests: Array<Record<string, unknown>> = [];
    const content = 'The verifier found evidence for the acceptance criterion.';
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      additionalExtensionPaths: [extensionPath('playbook')],
      additionalPromptTemplatePaths: [
        join(import.meta.dirname, '../../../../domains/code/prompts'),
        join(
          import.meta.dirname,
          '../../../../domains/testing/prompts/verify.md',
        ),
      ],
      extensionFactories: [
        (pi) => {
          pi.events.on(playbookReview, (data) => {
            const request = asRecord(data);
            if (!request) {
              throw new Error('Expected a Playbook review request');
            }
            requests.push(request);
            request.result = Promise.resolve([
              { agent: 'verifier', status: 'ok', text: content },
            ]);
          });
        },
      ],
    });
    await resourceLoader.reload({ resolveProjectTrust: async () => false });
    expect(resourceLoader.getExtensions().errors).toEqual([]);
    const modelRuntime = await ModelRuntime.create({
      authPath: join(agentDir, 'auth.json'),
      modelsPath: null,
      modelsStorePath: join(agentDir, 'models-cache.json'),
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    vi.spyOn(modelRuntime, 'hasConfiguredAuth').mockReturnValue(false);
    vi.spyOn(modelRuntime, 'checkAuth').mockResolvedValue(undefined);
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      modelRuntime,
      resourceLoader,
      sessionManager: SessionManager.inMemory(cwd),
      settingsManager,
      noTools: 'all',
    });
    try {
      await session.bindExtensions({ mode: 'tui' });
      const commands = resourceLoader
        .getExtensions()
        .extensions.flatMap((extension) => [...extension.commands.keys()]);
      expect(commands).toContain('challenge');
      expect(commands).not.toContain('plan');
      for (const name of [
        'audit',
        'review',
        'no-comments',
        'blast-radius',
      ]) {
        expect(commands).not.toContain(name);
        expect(
          resourceLoader
            .getPrompts()
            .prompts.some((prompt) => prompt.name === name),
        ).toBe(true);
      }
      const brief = 'README.md links to the setup guide';
      await session.prompt(`/verify ${brief}`);

      expect(requests).toEqual([
        expect.objectContaining({ agents: ['verifier'], readOnly: true }),
      ]);
      expect(requests[0]?.task).toContain(
        `Target and acceptance criteria: ${brief}`,
      );
      expect(requests[0]?.task).not.toContain('$@');
      expect(session.messages).toContainEqual(
        expect.objectContaining({ customType: 'playbook-review', content }),
      );
    } finally {
      session.dispose();
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
