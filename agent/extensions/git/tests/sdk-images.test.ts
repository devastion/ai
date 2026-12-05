import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { Context } from '@earendil-works/pi-ai';
import { createAgentSession, DefaultResourceLoader, SessionManager } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';

import registerGit from '../index.ts';
import { buildCommitPrompt } from '../src/commit.ts';
import { workflowInstructions } from '../src/workflows.ts';

describe('sdk TUI image forwarding', () => {
  it.each([
    ['/commit --mono', buildCommitPrompt('--mono', 'tui')],
    ['/pr main', workflowInstructions('pr', 'main')],
  ])('forwards %s to the offline provider as one transformed user turn', async (input, expected) => {
    const root = mkdtempSync(join(tmpdir(), 'git-sdk-images-'));
    const cwd = join(root, 'workspace');
    const agentDir = join(root, 'agent');
    mkdirSync(cwd);
    mkdirSync(agentDir);
    writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ images: { autoResize: false } }));
    const requests: Context[] = [];
    function provider(pi: ExtensionAPI): void {
      pi.registerProvider('image-probe', {
        baseUrl: 'http://localhost',
        apiKey: 'fake',
        api: 'image-probe-api',
        models: [
          {
            id: 'fake',
            name: 'fake',
            reasoning: false,
            input: ['text', 'image'],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 100_000,
            maxTokens: 1000,
          },
        ],
        streamSimple: (model, context) => {
          requests.push(structuredClone(context));
          const stream = createAssistantMessageEventStream();
          const message = {
            role: 'assistant' as const,
            content: [{ type: 'text' as const, text: 'ok' }],
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: 'stop' as const,
            timestamp: Date.now(),
          };
          queueMicrotask(() => {
            stream.push({ type: 'done', reason: 'stop', message });
            stream.end();
          });
          return stream;
        },
      });
    }
    let session: Awaited<ReturnType<typeof createAgentSession>>['session'] | undefined;
    try {
      const loader = new DefaultResourceLoader({
        cwd,
        agentDir,
        extensionFactories: [registerGit, provider],
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
      });
      await loader.reload();
      const created = await createAgentSession({
        cwd,
        agentDir,
        resourceLoader: loader,
        sessionManager: SessionManager.inMemory(),
        noTools: 'all',
      });
      ({ session } = created);
      await session.bindExtensions({ mode: 'tui' });
      const model = session.modelRuntime.getModel('image-probe', 'fake');
      if (!model) {
        throw new Error('Fake model was not registered');
      }
      await session.setModel(model);
      const image = {
        type: 'image' as const,
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=',
        mimeType: 'image/png',
      };
      await session.prompt(input, { images: [image] });

      expect(requests).toHaveLength(1);

      const users = requests[0]?.messages.filter((message) => message.role === 'user');

      expect(users).toHaveLength(1);
      expect(users?.[0]?.content).toStrictEqual([{ type: 'text', text: expected }, image]);
      expect(session.messages.filter((message) => message.role === 'user')).toHaveLength(1);

      await session.prompt(input, { source: 'extension', images: [image] });

      expect(requests).toHaveLength(2);

      const extensionUsers = requests[1]?.messages.filter((message) => message.role === 'user');

      expect(extensionUsers).toHaveLength(2);
      expect(extensionUsers?.[1]?.content).toStrictEqual([{ type: 'text', text: input }, image]);
    } finally {
      session?.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
