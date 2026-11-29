import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import { ProcessExtension } from './extension.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';
export { EXIT_ENTRY, MESSAGE_TYPE, STATUS_KEY } from './extension.ts';
export { GUARD_MISSING } from './follow.ts';

/** Builds the extension. Tests inject `spawn`, timers and the process object. */
export function createProcessExtension(deps: Deps): (pi: ExtensionAPI) => void {
  return (pi) => {
    new ProcessExtension(pi, deps).register();
  };
}

/** Runs and manages background processes (dev servers, watchers); stops them with the session. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function processExtension(pi: ExtensionAPI): void {
  createProcessExtension(realDeps())(pi);
}
