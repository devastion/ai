/* oxlint-disable vitest/prefer-to-be-truthy -- vitest/prefer-strict-boolean-matchers asks for toBe(true) and toBe(false), which these two rules forbid */
import { describe, expect, it } from 'vitest';

import { cwdLine, rewritePrompt, sshParagraph } from '../src/prompt.ts';

const target = { host: 'me@devbox', path: '/srv/app' };

describe('rewritePrompt', () => {
  it('replaces the 1.7.0 <cwd> section and appends the paragraph', () => {
    const prompt = 'Intro\n\n<cwd>\n/Users/me/proj\n</cwd>\n\nOutro';
    const result = rewritePrompt(prompt, target);
    expect(result).toContain(`<cwd>\n${cwdLine(target)}\n</cwd>`);
    expect(result).not.toContain('/Users/me/proj');
    expect(result.endsWith(sshParagraph('me@devbox'))).toBe(true);
  });

  it('replaces a plain working-directory line', () => {
    const result = rewritePrompt('A\nCurrent working directory: /Users/me/proj\nB', target);
    expect(result).toBe(
      `A\nCurrent working directory: /srv/app on me@devbox (via SSH)\nB\n\n${sshParagraph('me@devbox')}`,
    );
  });

  it('appends the line and the paragraph when no cwd is found', () => {
    const result = rewritePrompt('Just a prompt', target);
    expect(result).toBe(`Just a prompt\n\n${cwdLine(target)}\n\n${sshParagraph('me@devbox')}`);
  });

  it('keeps $ sequences in the path literal', () => {
    const result = rewritePrompt('<cwd>\n/x\n</cwd>', { host: 'h', path: "/srv/$&'" });
    expect(result).toContain("/srv/$&' on h");
  });
});
