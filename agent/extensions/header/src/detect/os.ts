import { ICONS } from '../editors.ts';
import type { Part } from '../store.ts';
import type { DetectDeps } from './deps.ts';

const OS_RELEASE = '/etc/os-release';
const PRETTY_NAME = /^PRETTY_NAME=(?<value>.*)$/mu;
const QUOTES = /^(?<quote>["'])(?<inner>.*)\k<quote>$/u;

/** `label` and `icon` from the text of `/etc/os-release`; `Linux` when `PRETTY_NAME` is missing. */
export function parseOsRelease(text: string): Part {
  const raw = PRETTY_NAME.exec(text)?.groups?.['value']?.trim() ?? '';
  const name = (QUOTES.exec(raw)?.groups?.['inner'] ?? raw).trim();
  const label = name === '' ? 'Linux' : name;
  return { label, icon: label.includes('NixOS') ? ICONS.nixos : ICONS.linux };
}

async function detectDarwin(deps: DetectDeps): Promise<Part> {
  const result = await deps.exec('sw_vers', ['-productVersion']);
  const version = result.code === 0 ? result.stdout.trim() : '';
  return { label: version === '' ? 'macOS' : `macOS ${version}`, icon: ICONS.apple };
}

async function detectLinux(deps: DetectDeps): Promise<Part> {
  try {
    return parseOsRelease(await deps.readFile(OS_RELEASE));
  } catch {
    return parseOsRelease('');
  }
}

/** Never rejects. `undefined` is reserved for an unexpected failure. */
export async function detectOs(deps: DetectDeps): Promise<Part | undefined> {
  try {
    if (deps.platform === 'darwin') {
      return await detectDarwin(deps);
    }
    if (deps.platform === 'linux') {
      return await detectLinux(deps);
    }
    return { label: `${deps.osInfo.type} ${deps.osInfo.release}`, icon: ICONS.generic };
  } catch {
    return deps.platform === 'darwin' ? { label: 'macOS', icon: ICONS.apple } : undefined;
  }
}
