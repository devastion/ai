import { ICONS } from '../editors.ts';
import type { Part } from '../store.ts';
import type { DetectDeps } from './deps.ts';

const VERSION = /\d+\.\d+\.\d+/u;

export function parseVersion(stdout: string): string | undefined {
  return VERSION.exec(stdout)?.[0];
}

/** Never rejects. A missing binary, non-zero exit, timeout or unparsable output gives `undefined`. */
export async function detectPiBolt(deps: DetectDeps): Promise<Part | undefined> {
  try {
    const result = await deps.exec('pi-bolt', ['--version']);
    const version = result.code === 0 ? parseVersion(result.stdout) : undefined;
    return version === undefined ? undefined : { label: `Pi-Bolt ${version}`, icon: ICONS.piBolt };
  } catch {
    return undefined;
  }
}
