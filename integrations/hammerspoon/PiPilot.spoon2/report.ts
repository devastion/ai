import { basename } from './format.js';
import type { RpcProcess } from './rpc.js';
import { settings } from './settings.js';

export type ReportState = 'working' | 'waiting' | 'idle' | 'done' | 'ended';

interface ReportPayload {
  id: string;
  state: ReportState;
  cwd: string;
  pid: number;
  at: number;
  name: string;
  source: 'pilot';
}

type Handle = (payload: ReportPayload) => void;

function isHandle(value: unknown): value is Handle {
  return typeof value === 'function';
}

function hasHandle(value: unknown): value is { handle: Handle } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'handle' in value &&
    isHandle(value.handle)
  );
}

function piHandle(): Handle | undefined {
  const spoon: unknown = Object.entries(hs.spoons).find(
    ([key]) => key === 'Pi',
  )?.[1];
  return hasHandle(spoon) ? spoon.handle : undefined;
}

export function reportStateOf(process: RpcProcess): ReportState {
  if (process.state === 'dead') {
    return 'ended';
  }
  if (process.displayState === 'waiting-ui') {
    return 'waiting';
  }
  return process.busy ? 'working' : 'idle';
}

export function reportToPi(process: RpcProcess, state: ReportState): void {
  if (!settings().reportToPi || process.pid <= 0) {
    return;
  }
  piHandle()?.({
    id: `pilot:${process.root}`,
    state,
    cwd: process.root,
    pid: process.pid,
    at: Date.now(),
    name: basename(process.root),
    source: 'pilot',
  });
}
