// Bundled resources: the repo's skills/ and prompts/, which the build copies beside the binary, added to Pi's own. Pi
// appends these paths after the user's and the project's, so a skill or prompt template of the same name there wins.
import { join } from 'node:path';
import { getPackageDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function extension(pi: ExtensionAPI): void {
  pi.on('resources_discover', () => ({
    skillPaths: [join(getPackageDir(), 'skills')],
    promptPaths: [join(getPackageDir(), 'prompts')],
  }));
}
