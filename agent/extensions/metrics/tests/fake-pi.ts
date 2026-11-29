/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createMetrics } from '../src/index.ts';
import type { Deps } from '../src/index.ts';
import type { StoreFs } from '../src/store.ts';

export type HarnessOptions = {
  failAppend?: boolean;
  files?: Map<string, string>;
  enabled?: boolean;
  skills?: string[];
  hasUI?: boolean;
};

export function createHarness(options: HarnessOptions = {}) {
  const files = options.files ?? new Map<string, string>();
  const ui = createUiRecord();
  const clock = { time: new Date('2026-05-10T12:00:00Z') };
  const failing = { value: options.failAppend === true };
  const unlinked: string[] = [];
  const fs: StoreFs = {
    appendFile: async (path, data) => {
      await Promise.resolve();
      if (failing.value) {
        throw new Error('disk full');
      }
      files.set(path, (files.get(path) ?? '') + data);
    },
    mkdir: async () => {
      await Promise.resolve();
    },
    readdir: async () => {
      await Promise.resolve();
      return [...files.keys()].map((p) => p.slice(p.lastIndexOf('/') + 1));
    },
    readLines: async function* readLines(path) {
      await Promise.resolve();
      for (const line of (files.get(path) ?? '').split('\n')) {
        yield line;
      }
    },
    unlink: async (path) => {
      await Promise.resolve();
      unlinked.push(path);
      files.delete(path);
    },
  };
  const deps: Deps = {
    dir: () => '/m',
    fs,
    now: () => clock.time,
    loadConfig: async () => {
      await Promise.resolve();
      return {
        config: { enabled: options.enabled ?? true, retentionDays: 90, recordBashSubcommand: true },
        warnings: [],
      };
    },
    listSkills: async () => {
      await Promise.resolve();
      return options.skills ?? [];
    },
    intervalMs: 5000,
  };
  const core = createFakePiCore();
  createMetrics(core.api, deps);
  const ctx = {
    cwd: '/work/my-proj',
    hasUI: options.hasUI ?? true,
    sessionManager: { getSessionId: () => 'sess-1' },
    ui: recordingUi(ui),
  };
  return {
    core,
    ctx,
    files,
    failing,
    unlinked,
    clock,
    notifications: ui.notifications,
    emit: async (name: string, event: Record<string, unknown> = {}) => {
      const result = await core.emit(name, { type: name, ...event }, ctx);
      return result;
    },
    /** All records written to files, parsed. */
    written: () =>
      [...files.values()]
        .flatMap((text) => text.split('\n'))
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
