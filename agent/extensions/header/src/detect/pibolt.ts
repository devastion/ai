import { ICONS } from '../editors.ts';
import type { Part } from '../store.ts';
import type { DetectDeps } from './deps.ts';

const SEMVER = String.raw`\d+\.\d+\.\d+(?:-[\dA-Za-z-]+(?:\.[\dA-Za-z-]+)*)?(?:\+[\dA-Za-z-]+(?:\.[\dA-Za-z-]+)*)?`;
const PLAIN_VERSION = new RegExp(String.raw`^pi-bolt (${SEMVER})$`, 'iu');
const COMBINED_VERSION = new RegExp(
  String.raw`^${SEMVER} \(pi-bolt (${SEMVER}), [^\s\r\n][^\r\n]*\)$`,
  'iu',
);

export function parseVersion(stdout: string): string | undefined {
  const output = stdout.trim();
  return PLAIN_VERSION.exec(output)?.[1] ?? COMBINED_VERSION.exec(output)?.[1];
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
