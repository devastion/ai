import { secretGitignoreLines } from '@devastion/pi-lib';

const GENERATED = [
  '.git/',
  'node_modules/',
  '.venv/',
  '__pycache__/',
  '.DS_Store',
  'dist/',
  'build/',
  '.next/',
];

/** Contents of the shadow repo's `info/exclude`. The user's own `.gitignore` files apply as well. */
export function excludeFileText(extraExcludes: readonly string[]): string {
  const lines = [...GENERATED, ...secretGitignoreLines(), ...extraExcludes];
  return `${lines.join('\n')}\n`;
}
