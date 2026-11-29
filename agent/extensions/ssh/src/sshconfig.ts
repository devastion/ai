import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOST_LINE = /^\s*host(?:\s+|\s*=\s*)(?<names>.+?)\s*$/iu;
const PATTERN_CHARS = /[*?!]/u;

/** `Host` aliases from an ssh config, without wildcard, negated or empty patterns. */
export function parseHostEntries(text: string): string[] {
  const names = text
    .split('\n')
    .flatMap((line) => HOST_LINE.exec(line)?.groups?.['names']?.split(/\s+/u) ?? [])
    .filter((name) => name !== '' && !PATTERN_CHARS.test(name));
  return [...new Set(names)];
}

/** Reads `~/.ssh/config`; a missing or unreadable file gives no hosts. */
export async function readHostEntries(path = join(homedir(), '.ssh', 'config')): Promise<string[]> {
  try {
    return parseHostEntries(await readFile(path, 'utf8'));
  } catch {
    return [];
  }
}
