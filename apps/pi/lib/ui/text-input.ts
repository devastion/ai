import type { Theme } from '@earendil-works/pi-coding-agent';
import { Input, visibleWidth } from '@earendil-works/pi-tui';

import { spread } from './layout.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

export function textInput(theme: Theme, invitation: string): Input {
  const s = styles(theme);
  return new Input({
    prompt: s.accent('> '),
    placeholder: invitation + glyphs().ellipsis,
    placeholderStyle: s.meta,
  });
}

// The input is the only row that takes the cursor, so a status such as "2 of 5" sits at its right edge.
export function inputRow(input: Input, width: number, status = ''): string {
  const size = Math.max(1, width);
  if (!status) {
    return input.render(size)[0] ?? '';
  }
  const room = Math.max(1, size - visibleWidth(status) - 1);
  return spread(input.render(room)[0] ?? '', status, size);
}
