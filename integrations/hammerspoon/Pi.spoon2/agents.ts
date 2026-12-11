import type { AgentPayload, PayloadState } from './payload';

export type AgentState = Exclude<PayloadState, 'ended'>;

export interface Agent extends AgentPayload {
  state: AgentState;
  since: number;
  heardAt: number;
}

export const STATE_ORDER: ReadonlyArray<AgentState> = [
  'waiting',
  'working',
  'done',
  'idle',
];
export const STATE_SYMBOLS: Record<AgentState, string> = {
  waiting: '!',
  working: '…',
  done: '✓',
  idle: '·',
};

const STATES = new Set<string>(STATE_ORDER).add('ended');
const REQUIRED_FIELDS = {
  id: 'string',
  cwd: 'string',
  pid: 'number',
  at: 'number',
} as const satisfies Record<string, 'string' | 'number'>;
const OPTIONAL_FIELDS = [
  'name',
  'last',
  'tmuxPane',
  'tmuxSocket',
  'tmuxBin',
  'bundleId',
];
const WAIT_KINDS: ReadonlySet<string> = new Set([
  'select',
  'multiSelect',
  'confirm',
  'input',
  'editor',
  'wizard',
]);

export const agents = new Map<string, Agent>();

export function basename(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path;
}

export function labelOf(agent: Agent): string {
  return agent.name ?? basename(agent.cwd);
}

export function payloadProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) {
    return 'not an object';
  }
  const fields = new Map<string, unknown>(Object.entries(value));
  for (const [key, type] of Object.entries(REQUIRED_FIELDS)) {
    if (typeof fields.get(key) !== type) {
      return `${key} is not a ${type}`;
    }
  }
  const state = fields.get('state');
  if (typeof state !== 'string' || !STATES.has(state)) {
    return 'state is unknown';
  }
  for (const key of OPTIONAL_FIELDS) {
    const field = fields.get(key);
    if (field !== undefined && typeof field !== 'string') {
      return `${key} is not a string`;
    }
  }
  const wait = fields.get('wait');
  if (wait !== undefined && !isWait(wait)) {
    return 'wait is not a wait';
  }
  return undefined;
}

function isWait(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const fields = new Map<string, unknown>(Object.entries(value));
  return (
    WAIT_KINDS.has(String(fields.get('kind'))) &&
    typeof fields.get('summary') === 'string'
  );
}

export function isPayload(value: unknown): value is AgentPayload {
  return payloadProblem(value) === undefined;
}

export function inState(state: AgentState): Array<Agent> {
  return [...agents.values()]
    .filter((agent) => agent.state === state)
    .toSorted((a, b) => a.since - b.since);
}

export function mostRecentlyHeard(): Agent | undefined {
  return [...agents.values()].toSorted((a, b) => b.heardAt - a.heardAt).at(0);
}

export function sortedAgents(): Array<Agent> {
  return [...agents.values()].toSorted(
    (a, b) =>
      STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
      a.since - b.since,
  );
}
