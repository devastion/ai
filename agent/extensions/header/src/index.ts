/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's extension API and context types are mutable platform types */
import { readFile } from 'node:fs/promises';
import { release, type as osType } from 'node:os';

import { VERSION } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { Controller } from './controller.ts';
import type { Deps } from './controller.ts';
import { EXEC_TIMEOUT_MS } from './detect/deps.ts';

/*
 * Resolved VERIFY items (pi 1.7.0, node_modules/@earendil-works/*):
 * - Version: `VERSION` is exported by @earendil-works/pi-coding-agent (config.d.ts).
 * - Header API: `ctx.ui.setHeader((tui, theme) => component)`; `tui.requestRender()` repaints (header.ts).
 * - Width helpers: `visibleWidth`, `truncateToWidth` (pi-tui utils.d.ts); see header.ts.
 * - Theme: no raw colour getter; colors.ts parses `theme.getFgAnsi(token)`. Truecolor support is
 *   `theme.getColorMode()`.
 * - Events: `pi.events.emit(channel, data)` and `pi.events.on(channel, handler)`, which returns the unsubscribe.
 * - SSH state at start: the ssh extension answers `ssh/status/request/v1` by re-publishing, so a request
 *   at session_start reads the current state. Without an answer, detection starts at once and a later
 *   status event only hides or shows the line.
 * OPEN: Nerd Font glyph choices (editors.ts) and their 1-cell width in your terminal font.
 */

export function defaultDeps(): Deps {
  return {
    version: VERSION,
    detectDeps: (pi) => ({
      exec: async (command, args) => {
        const result = await pi.exec(command, [...args], { timeout: EXEC_TIMEOUT_MS });
        return { stdout: result.stdout, code: result.code };
      },
      readFile: async (path) => {
        const text = await readFile(path, 'utf8');
        return text;
      },
      platform: process.platform,
      env: process.env,
      osInfo: { type: osType(), release: release() },
    }),
  };
}

/** Wires pi events to the controller. Exported with injectable deps for tests. */
export function createHeaderExtension(pi: ExtensionAPI, deps: Deps): Controller {
  const controller = new Controller(pi, deps);
  pi.on('session_start', (_event, ctx) => {
    controller.start(ctx);
  });
  pi.on('session_shutdown', (_event, ctx) => {
    controller.stop(ctx);
  });
  return controller;
}

/** The startup header: logo, pi version and local environment. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function header(pi: ExtensionAPI): void {
  createHeaderExtension(pi, defaultDeps());
}
