import { describe, expect, it } from 'vitest';

import { started, theme, VALID_SUMMARY } from './fake-pi.ts';

describe('structured_output rendering', () => {
  it('shows the schema and fields collapsed, and the JSON expanded', async () => {
    const h = await started({ flags: { schema: 'summary' } });
    await h.prompt();
    const reply = await h.call({ ...VALID_SUMMARY, actionItems: ['one', 'two'] });
    const tool = h.tool();
    const collapsed = tool
      ?.renderResult(reply, { expanded: false }, theme)
      .render(200)
      .map((line) => line.trimEnd())
      .join('\n');

    expect(collapsed).toContain('summary\nheadline: h\nsummary: s\nactionItems:\n  1. one\n  2. two');

    const expanded = tool
      ?.renderResult(reply, { expanded: true }, theme)
      .render(200)
      .map((line) => line.trimEnd())
      .join('\n');

    expect(expanded).toContain('"actionItems": [');
  });
});
