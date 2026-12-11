import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

const EXEC_OPTIONS = { timeout: 500, maxBuffer: 1024 };
const OS_RELEASE_FILES = ['/etc/os-release', '/usr/lib/os-release'];

export function displayText(text: string): string {
  return stripVTControlCharacters(text)
    .replaceAll(/\p{Cc}/gu, '')
    .trim();
}

export function editorName(configured: string | undefined): string {
  const command =
    configured?.trim() ||
    process.env.VISUAL ||
    process.env.EDITOR ||
    (process.platform === 'win32' ? 'notepad' : 'nano');
  const editor = displayText(basename(command.split(' ', 1)[0] ?? ''));
  return editor === 'nvim' ? 'Neovim' : editor || 'unknown';
}

async function linuxName(): Promise<string> {
  for (const path of OS_RELEASE_FILES) {
    const content = await readFile(path, 'utf8').catch(() => undefined);
    if (content !== undefined) {
      const name = /^PRETTY_NAME=(.+)$/m.exec(content)?.[1];
      if (name) {
        return displayText(name.replaceAll(/^["']|["']$/g, ''));
      }
      break;
    }
  }
  return 'Linux';
}

async function output(
  pi: ExtensionAPI,
  command: string,
  args: Array<string>,
  cwd?: string,
): Promise<string> {
  const result = await pi
    .exec(command, args, { ...EXEC_OPTIONS, cwd })
    .catch(() => undefined);
  return result?.code === 0 ? displayText(result.stdout) : '';
}

export async function hostOS(pi: ExtensionAPI): Promise<string> {
  switch (process.platform) {
    case 'darwin': {
      const version = await output(pi, '/usr/bin/sw_vers', ['-productVersion']);
      return version ? `macOS ${version}` : 'macOS';
    }
    case 'linux':
      return linuxName();
    case 'win32':
      return 'Windows';
    default:
      return process.platform;
  }
}

export function gitBranch(pi: ExtensionAPI, cwd: string): Promise<string> {
  return output(pi, 'git', ['branch', '--show-current'], cwd);
}
