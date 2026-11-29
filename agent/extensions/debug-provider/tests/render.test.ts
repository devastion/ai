/* oxlint-disable unicorn/no-null -- the summary uses null for absent values */
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createHarness, theme } from './fake-pi.ts';
import type { Renderer } from './fake-pi.ts';

type H = ReturnType<typeof createHarness>;

async function captured(h: H, overrides: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  await h.emit('session_start');
  await h.command('on');
  await h.request({});
  await h.stream({ type: 'content_block_delta', n: 1 });
  await h.end(overrides);
  return h.captures()[0]?.data as Record<string, unknown>;
}

function renderText(h: H, data: unknown, expanded: boolean): string {
  const renderer = h.renderers.get('debug-provider:capture') as Renderer;
  const component = renderer(
    { data },
    { expanded, keyHint: (_id: string, text: string) => `[ctrl+o ${text}]`, keyText: () => '' },
    theme,
  ) as { render: (width: number) => string[] };
  return component.render(200).join('\n');
}

describe('capture entry renderer', () => {
  it('renders one boxed line with the expand hint, and the events when expanded', async () => {
    const h = createHarness();
    const data = await captured(h);
    const collapsed = renderText(h, data, false);
    expect(collapsed).toContain('⚙ anthropic/claude-x · 1 events · TTFT 0ms');
    expect(collapsed).toContain('cache 0%');
    expect(collapsed).toContain('[ctrl+o to expand]');
    const expanded = renderText(h, data, true);
    expect(expanded).toContain('"content_block_delta"');
    expect(expanded).toContain(String(data['file']));
  });

  it('says the file is unavailable when it is missing or null', async () => {
    const h = createHarness();
    const data = await captured(h);
    expect(renderText(h, { ...data, file: null }, true)).toContain('file unavailable');
    expect(renderText(h, { ...data, file: join(h.dir, 'gone.jsonl') }, true)).toContain('file unavailable');
  });

  it('uses the error colour for a provider error', async () => {
    const h = createHarness();
    const data = await captured(h, { stopReason: 'error', errorMessage: '429 rate limited' });
    expect(data['error']).toBe('429 rate limited');
    expect(renderText(h, data, false)).toContain('<error>⚙ anthropic/claude-x');
    expect(renderText(h, data, true)).toContain('<error>error: 429 rate limited</error>');
  });
});
