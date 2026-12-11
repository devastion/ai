import { agents, inState, isPayload, payloadProblem } from './agents';
import type { Agent, AgentState } from './agents';
import { releaseAwake, updateAwake } from './awake';
import { chooseAgent, closeChooser } from './chooser';
import { sendClipboardText, sendClipboardTo, sendSelection } from './clip';
import { alert, warn, warnOnce } from './log';
import { deliverKey, deliverReply } from './deliver';
import type { AgentKey } from './deliver';
import { createMenu, destroyMenu, renderMenu } from './menu';
import {
  notifyEntered,
  withdraw,
  withdrawAll,
  withdrawResolved,
} from './notify';
import { captureText } from './ocr';
import {
  bindSettings,
  DEFAULT_FEATURES,
  featureOn,
  MINUTE_MS,
} from './settings';
import type { Features } from './settings';
import { forgetLiveness, isAlive, queryAlive } from './liveness';
import { startPower, stopPower } from './power';
import { forgetServers, queryServers } from './tmux';
import {
  focusAgent,
  isInView,
  stopFocusWatcher,
  syncFocusWatcher,
} from './windows';

const TICK_SECONDS = 5;

let tick: HSTimer | null = null;
let restarting = false;

const pi = {
  features: { ...DEFAULT_FEATURES },
  terminals: ['com.mitchellh.ghostty'],
  awakeCapMinutes: 120,
  staleAfterMinutes: 30,
  notifyMinSeconds: 0,
  notifyActions: 'all' as const,
  announceWhenLocked: false,
  handle,
  focus,
  focusWaiting,
  chooseSession,
  bindings: {
    focusWaiting: whenOn('focus', focusWaiting),
    chooseSession: whenOn('focus', chooseSession),
    sendClipboard: whenOn('clip', () => void sendSelection()),
    captureText: whenOn('ocr', () => void captureText()),
  },
  sendClipboard: sendClipboardText,
  start,
  stop,
  shutdown,
};

bindSettings(pi);

const notifyHandlers = {
  focus,
  reply: (agent: Agent, text: string) => void deliverReply(agent, text),
  answer: (agent: Agent, key: AgentKey) => void deliverKey(agent, key),
};

const LOADER_PROPERTIES = [
  'name',
  'author',
  'version',
  'description',
  'bindHotkeys',
  'unbindHotkeys',
];
const KNOWN_SETTINGS = new Set([...Object.keys(pi), ...LOADER_PROPERTIES]);
const KNOWN_FEATURES = new Set(Object.keys(DEFAULT_FEATURES));
let warned = false;

function whenOn(feature: keyof Features, action: () => void): () => void {
  return () => {
    if (featureOn(feature)) {
      action();
    } else {
      alert(`The ${feature} feature is off`);
    }
  };
}

function handle(payload: unknown): void {
  if (!isPayload(payload)) {
    warnOnce(
      `payload:${payloadProblem(payload)}`,
      `ignored a malformed message: ${payloadProblem(payload)}`,
    );
    return;
  }
  if (payload.state === 'ended') {
    agents.delete(payload.id);
    withdraw(payload.id);
  } else {
    const previous = agents.get(payload.id);
    const state: AgentState = payload.state;
    const agent: Agent = {
      ...payload,
      state,
      since:
        previous !== undefined && previous.state === state
          ? previous.since
          : payload.at,
      heardAt: Date.now(),
    };
    agents.set(agent.id, agent);
    if (previous?.state !== state) {
      notifyEntered(agent, previous, notifyHandlers);
    }
  }
  refresh();
}

function pilotShowPanel(root: string): void {
  const spoon: unknown = Object.entries(hs.spoons).find(
    ([key]) => key === 'PiPilot',
  )?.[1];
  if (typeof spoon !== 'object' || spoon === null || !('showPanel' in spoon)) {
    return;
  }
  if (isShowPanel(spoon.showPanel)) {
    spoon.showPanel(root);
  }
}

function isShowPanel(value: unknown): value is (root: string) => void {
  return typeof value === 'function';
}

function focus(id: string): void {
  const agent = agents.get(id);
  if (agent === undefined) {
    return;
  }
  if (agent.source === 'pilot') {
    pilotShowPanel(agent.cwd);
    return;
  }
  focusAgent(agent);
  withdraw(id);
  markSeen(agent);
  refresh();
}

function markSeen(agent: Agent): void {
  if (agent.state === 'done') {
    agent.state = 'idle';
    agent.since = Date.now();
  }
}

function focusWaiting(): void {
  const target = inState('waiting').at(0) ?? inState('done').at(-1);
  if (target === undefined) {
    alert('No agent is waiting');
    return;
  }
  focus(target.id);
}

function chooseSession(): void {
  chooseAgent((id, alternate) => {
    const agent = agents.get(id);
    if (agent === undefined) {
      return;
    }
    if (alternate) {
      sendClipboardTo(agent);
    } else {
      focus(id);
    }
  });
}

const URL_NAME = 'pi';
const urlActions = new Map<string, () => void>([
  ['focusWaiting', () => pi.bindings.focusWaiting()],
  ['chooseSession', () => pi.bindings.chooseSession()],
]);

function handleUrl(_name: string, params: Record<string, string>): void {
  const action = params['action'] ?? '';
  if (action === 'focus') {
    const id = params['id'];
    if (id !== undefined) {
      focus(id);
    }
    return;
  }
  const run = urlActions.get(action);
  if (run === undefined) {
    alert(`Unknown Pi action: ${action}`);
    return;
  }
  run();
}

function checkSeen(): void {
  let changed = false;
  for (const agent of inState('done')) {
    if (isInView(agent)) {
      markSeen(agent);
      changed = true;
    }
  }
  if (changed || agents.size > 0) {
    refresh();
  }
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
    warn(`ignored unsupported settings: ${ignored.join(', ')}`);
  }
}

function sweep(): void {
  const cutoff = Date.now() - pi.staleAfterMinutes * MINUTE_MS;
  for (const [id, agent] of agents) {
    const silent =
      (agent.state === 'working' || agent.state === 'waiting') &&
      agent.heardAt < cutoff;
    if (silent || !isAlive(agent.pid)) {
      agents.delete(id);
    }
  }
}

function isBusy(): boolean {
  return inState('working').length + inState('waiting').length > 0;
}

function refresh(): void {
  sweep();
  withdrawResolved(agents);
  updateAwake(isBusy());
  renderMenu();
}

function onTick(): void {
  syncFocusWatcher(onTerminalFocus);
  queryServers(
    [...agents.values()].filter(
      (agent) => agent.state === 'waiting' || agent.state === 'done',
    ),
    checkSeen,
  );
  queryAlive(
    [...agents.values()].map((agent) => agent.pid),
    refresh,
  );
  checkSeen();
}

function onTerminalFocus(): void {
  queryServers(agents.values(), checkSeen);
  checkSeen();
}

function reload(): void {
  if (restarting) {
    return;
  }
  restarting = true;
  hs.timer.doAfter(0, () => {
    stop();
    start();
    restarting = false;
  });
}

function start(): typeof pi {
  warnUnsupported();
  if (featureOn('focus')) {
    createMenu({ focus, reload, isBusy });
  }
  tick ??= hs.timer.doEvery(TICK_SECONDS, onTick);
  startPower(onTick);
  hs.urlevent.bind(URL_NAME, handleUrl);
  syncFocusWatcher(onTerminalFocus);
  refresh();
  return pi;
}

function stop(): typeof pi {
  tick?.stop();
  tick = null;
  stopFocusWatcher();
  stopPower();
  hs.urlevent.bind(URL_NAME, null);
  forgetServers();
  forgetLiveness();
  closeChooser();
  withdrawAll();
  destroyMenu();
  releaseAwake();
  return pi;
}

function shutdown(): void {
  withdrawAll();
  releaseAwake();
  stopPower();
  hs.urlevent.bind(URL_NAME, null);
}

export = pi;
