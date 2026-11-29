import { basename } from 'node:path';

import { editorPart } from '../editors.ts';
import type { Part } from '../store.ts';

const WHITESPACE = /\s+/u;

/** `$VISUAL`, else `$EDITOR`; the first word's basename picks the label and icon. */
export function editorFromEnv(env: Readonly<Record<string, string | undefined>>): Part | undefined {
  const value = [env['VISUAL'], env['EDITOR']].find(
    (candidate) => (candidate?.trim() ?? '') !== '',
  );
  const binary = basename(value?.trim().split(WHITESPACE)[0] ?? '');
  return binary === '' ? undefined : editorPart(binary);
}
