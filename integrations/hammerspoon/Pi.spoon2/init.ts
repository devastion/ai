import type { AgentPayload, PayloadState } from './payload';

type AgentState = Exclude<PayloadState, 'ended'>;

interface Agent extends AgentPayload {
  state: AgentState;
  since: number;
  heardAt: number;
}

const LOG = '[Pi]';
const MINUTE_MS = 60_000;
const SWEEP_SECONDS = 60;
const STATE_ORDER: ReadonlyArray<AgentState> = [
  'waiting',
  'working',
  'done',
  'idle',
];
const STATE_SYMBOLS: Record<AgentState, string> = {
  waiting: '!',
  working: '…',
  done: '✓',
  idle: '·',
};
const SLEEP_TYPE = 'systemIdle';
const STATES = new Set<string>([...STATE_ORDER, 'ended']);

const agents = new Map<string, Agent>();
let menu: HSMenuBarItem | null = null;
let sweeper: HSTimer | null = null;
let awakeSince: number | null = null;
let capped = false;
let warned = false;

const pi = {
  features: { focus: true, awake: true },
  terminals: ['com.mitchellh.ghostty'],
  awakeCapMinutes: 120,
  staleAfterMinutes: 30,
  handle,
  focus,
  focusWaiting,
  bindHotkeys,
  start,
  stop,
  shutdown,
};

const KNOWN_SETTINGS = new Set(Object.keys(pi));
const KNOWN_FEATURES = new Set(Object.keys(pi.features));

function basename(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path;
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isPayload(value: unknown): value is AgentPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'state' in value &&
    typeof value.state === 'string' &&
    STATES.has(value.state) &&
    'cwd' in value &&
    typeof value.cwd === 'string' &&
    'pid' in value &&
    typeof value.pid === 'number' &&
    'at' in value &&
    typeof value.at === 'number' &&
    optionalString('tmuxPane' in value ? value.tmuxPane : undefined) &&
    optionalString('tmuxSocket' in value ? value.tmuxSocket : undefined) &&
    optionalString('tmuxBin' in value ? value.tmuxBin : undefined)
  );
}

function handle(payload: unknown): void {
  if (!isPayload(payload)) {
    console.warn(`${LOG} ignored a malformed message`);
    return;
  }
  if (payload.state === 'ended') {
    agents.delete(payload.id);
  } else {
    const previous = agents.get(payload.id);
    agents.set(payload.id, {
      ...payload,
      state: payload.state,
      since:
        previous !== undefined && previous.state === payload.state
          ? previous.since
          : payload.at,
      heardAt: Date.now(),
    });
  }
  refresh();
}

function focus(id: string): void {
  const agent = agents.get(id);
  if (agent === undefined) {
    return;
  }
  for (const bundleId of pi.terminals) {
    const app = hs.application.matchingBundleID(bundleId);
    if (app !== null) {
      app.activate();
      break;
    }
  }
  if (
    agent.tmuxBin !== undefined &&
    agent.tmuxSocket !== undefined &&
    agent.tmuxPane !== undefined
  ) {
    hs.task
      .runAsync(agent.tmuxBin, [
        '-S',
        agent.tmuxSocket,
        'switch-client',
        '-t',
        agent.tmuxPane,
      ])
      .catch((error: unknown) => {
        console.error(`${LOG} tmux switch-client failed: ${String(error)}`);
      });
  }
  if (agent.state === 'done') {
    agent.state = 'idle';
    agent.since = Date.now();
    refresh();
  }
}

function inState(state: AgentState): Array<Agent> {
  return [...agents.values()]
    .filter((agent) => agent.state === state)
    .toSorted((a, b) => a.since - b.since);
}

function focusWaiting(): void {
  const target = inState('waiting').at(0) ?? inState('done').at(-1);
  if (target === undefined) {
    hs.ui.alert('No agent is waiting').show();
    return;
  }
  focus(target.id);
}

function bindHotkeys(mapping: unknown): typeof pi {
  if (
    typeof mapping === 'object' &&
    mapping !== null &&
    Object.keys(mapping).length > 0
  ) {
    console.warn(
      `${LOG} binds no hotkeys; ignored: ${Object.keys(mapping).join(', ')}. Bind focusWaiting() yourself.`,
    );
  }
  return pi;
}

function warnUnsupported(): void {
  if (warned) {
    return;
  }
  warned = true;
  const settings = Object.keys(pi).filter((key) => !KNOWN_SETTINGS.has(key));
  const features = Object.entries(pi.features)
    .filter(([key, on]) => !KNOWN_FEATURES.has(key) && Boolean(on))
    .map(([key]) => `features.${key}`);
  const ignored = [...settings, ...features];
  if (ignored.length > 0) {
    console.warn(`${LOG} ignored unsupported settings: ${ignored.join(', ')}`);
  }
}

function sweep(): void {
  const cutoff = Date.now() - pi.staleAfterMinutes * MINUTE_MS;
  for (const [id, agent] of agents) {
    if (agent.heardAt < cutoff) {
      agents.delete(id);
    }
  }
}

function setAwake(active: boolean): void {
  if (!active) {
    capped = false;
  }
  const overCap =
    awakeSince !== null &&
    Date.now() - awakeSince > pi.awakeCapMinutes * MINUTE_MS;
  if (overCap) {
    capped = true;
    console.log(
      `${LOG} the Mac may sleep again: the ${pi.awakeCapMinutes}-minute awake cap ran out`,
    );
  }
  const want = active && pi.features.awake && !capped;
  if (want && awakeSince === null) {
    hs.power.preventSleep(SLEEP_TYPE);
    awakeSince = Date.now();
  } else if (!want && awakeSince !== null) {
    hs.power.allowSleep(SLEEP_TYPE);
    awakeSince = null;
  }
}

function menuItems(): Array<HSMenuItem> {
  const sorted = [...agents.values()].toSorted(
    (a, b) =>
      STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
      a.since - b.since,
  );
  const items: Array<HSMenuItem> = sorted.map((agent) => ({
    title: `${STATE_SYMBOLS[agent.state]}  ${basename(agent.cwd)}  ${agent.state}`,
    tooltip: agent.cwd,
    fn: () => {
      focus(agent.id);
    },
  }));
  if (awakeSince !== null) {
    items.push(
      { title: '-' },
      { title: 'Keeping the Mac awake', disabled: true },
    );
  }
  return items;
}

function refresh(): void {
  sweep();
  const states = new Set([...agents.values()].map((agent) => agent.state));
  setAwake(states.has('working') || states.has('waiting'));
  if (menu === null) {
    return;
  }
  const top = STATE_ORDER.find((state) => states.has(state));
  if (top === undefined) {
    menu.hide();
    return;
  }
  menu.title = `π${STATE_SYMBOLS[top]}`;
  menu.setTooltip(`Pi: ${agents.size} agent${agents.size === 1 ? '' : 's'}`);
  menu.show();
}

function start(): typeof pi {
  warnUnsupported();
  if (pi.features.focus && menu === null) {
    menu = hs.menubar.create(true);
    menu.setMenu(menuItems);
  }
  if (sweeper === null) {
    sweeper = hs.timer.doEvery(SWEEP_SECONDS, refresh);
  }
  refresh();
  return pi;
}

function stop(): typeof pi {
  menu?.destroy();
  menu = null;
  sweeper?.stop();
  sweeper = null;
  setAwake(false);
  return pi;
}

function shutdown(): void {
  setAwake(false);
}

export = pi;
