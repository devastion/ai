import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';

/** Path of an extension's global config file, e.g. `agentConfigPath('ssh.json')`. */
export function agentConfigPath(fileName: string): string {
  return join(getAgentDir(), fileName);
}

export function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type JsonFile =
  | { readonly kind: 'ok'; readonly value: unknown }
  /** Normal: the user has not created the file. No warning is due. */
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly error: unknown }
  | { readonly kind: 'invalid'; readonly error: unknown };

/**
 * Reads and parses a JSON file without throwing. Each extension turns the result into its own
 * warning text, so messages stay specific while the read and parse steps are shared.
 */
export async function readJsonFile(path: string): Promise<JsonFile> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error: unknown) {
    return isMissingFile(error) ? { kind: 'missing' } : { kind: 'unreadable', error };
  }
  try {
    return { kind: 'ok', value: JSON.parse(text) };
  } catch (error: unknown) {
    return { kind: 'invalid', error };
  }
}
