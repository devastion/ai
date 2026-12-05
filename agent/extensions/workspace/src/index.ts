import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { switchWorkspace } from './switch.ts';

export default function workspace(pi: ExtensionAPI): void {
  pi.registerCommand('workspace', {
    description: 'Continue a copy of this session in another local directory: /workspace <path>',
    handler: async (args, ctx) => {
      await switchWorkspace(pi, args, ctx);
    },
  });
}
