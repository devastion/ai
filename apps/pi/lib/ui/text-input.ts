import type { Theme } from '@earendil-works/pi-coding-agent';
import { Input } from '@earendil-works/pi-tui';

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

export function inputRow(input: Input, width: number): string {
  return input.render(Math.max(1, width))[0] ?? '';
}
