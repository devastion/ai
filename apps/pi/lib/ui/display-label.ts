import {
  replaceControlCharacters,
  stripTerminalSequences,
} from '@earendil-works/pi-tui';

export function displayLabel(text: string): string {
  return replaceControlCharacters(stripTerminalSequences(text))
    .replaceAll(/[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ')
    .trim();
}
