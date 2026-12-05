import { isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { featureEnabled, readConfig } from './config.ts';
import { installCore } from './core.ts';
import type { Core } from './core.ts';
import { installDesk, readDeskSettings } from './desk.ts';
import { installTitleMap } from './titlemap.ts';
import type { TitleMap } from './titlemap.ts';
import type { LoadConfig } from './types.ts';

export type HammerspoonOptions = {
  /** Replaces the read of `~/.pi/agent/hs-bridge.json`, for tests. */
  loadConfig?: LoadConfig;
  /** Replaces the process working directory for project settings in tests. */
  projectCwd?: string;
};

/**
 * Builds one extension instance. Feature flags are read once here, as in the source; the
 * connection settings are read again on every registration attempt.
 */
export function createHammerspoon(
  pi: ExtensionAPI,
  options: HammerspoonOptions = {},
): Core & { ready: Promise<void> } {
  const loadConfig = options.loadConfig ?? readConfig;
  let features: unknown = {};
  async function load(): Promise<void> {
    try {
      const loaded = await loadConfig();
      ({ features } = loaded);
    } catch {
      // No or invalid bridge config: every feature keeps its default.
      features = {};
    }
  }
  const ready = load();
  let title: TitleMap | null = null;
  const core = installCore(pi, {
    beaconEnabled: () => featureEnabled(features, 'beacon'),
    ready,
    loadConfig,
    // The title resets before the core awaits its DELETE, so a pending write cannot fire meanwhile.
    onStop: () => {
      title?.stop();
    },
  });
  title = installTitleMap(pi, {
    getSession: core.getSession,
    enabled: () => featureEnabled(features, 'titlemap'),
    ready,
  });
  async function loadDesk(): Promise<void> {
    await ready;
    if (!isRecord(features) || features['desk'] !== true) {
      return;
    }
    const settings = await readDeskSettings(options.projectCwd ?? process.cwd());
    if (settings) {
      installDesk(pi, core, settings);
    }
  }
  const deskReady = loadDesk();
  return Object.assign(core, { ready: deskReady });
}

export default async function hammerspoon(pi: ExtensionAPI): Promise<void> {
  await createHammerspoon(pi).ready;
}
