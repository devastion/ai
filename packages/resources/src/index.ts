import { join } from 'node:path';
import { getPackageDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function extension(pi: ExtensionAPI): void {
  pi.on('resources_discover', () => ({
    skillPaths: [join(getPackageDir(), 'skills')],
    promptPaths: [join(getPackageDir(), 'prompts')],
    themePaths: [join(getPackageDir(), 'themes')],
  }));
}
