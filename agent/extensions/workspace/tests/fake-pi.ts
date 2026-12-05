import { createFakePiCore } from '@devastion/pi-lib/testing';

import workspace from '../index.ts';

export function fakePi(commands: ReadonlyArray<{ readonly name: string }> = []): ReturnType<typeof createFakePiCore> {
  const core = createFakePiCore({ api: { getCommands: () => commands } });
  workspace(core.api);
  return core;
}
