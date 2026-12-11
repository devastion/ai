// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
const agents_1 = require("./agents");
const awake_1 = require("./awake");
const chooser_1 = require("./chooser");
const clip_1 = require("./clip");
const log_1 = require("./log");
const deliver_1 = require("./deliver");
const menu_1 = require("./menu");
const notify_1 = require("./notify");
const ocr_1 = require("./ocr");
const settings_1 = require("./settings");
const liveness_1 = require("./liveness");
const power_1 = require("./power");
const tmux_1 = require("./tmux");
const windows_1 = require("./windows");
const TICK_SECONDS = 5;
let tick = null;
let restarting = false;
const pi = {
    features: { ...settings_1.DEFAULT_FEATURES },
    terminals: ['com.mitchellh.ghostty'],
    awakeCapMinutes: 120,
    staleAfterMinutes: 30,
    notifyMinSeconds: 0,
    notifyActions: 'all',
    announceWhenLocked: false,
    handle,
    focus,
    focusWaiting,
    chooseSession,
    bindings: {
        focusWaiting: whenOn('focus', focusWaiting),
        chooseSession: whenOn('focus', chooseSession),
        sendClipboard: whenOn('clip', () => void (0, clip_1.sendSelection)()),
        captureText: whenOn('ocr', () => void (0, ocr_1.captureText)()),
    },
    sendClipboard: clip_1.sendClipboardText,
    start,
    stop,
    shutdown,
};
(0, settings_1.bindSettings)(pi);
const notifyHandlers = {
    focus,
    reply: (agent, text) => void (0, deliver_1.deliverReply)(agent, text),
    answer: (agent, key) => void (0, deliver_1.deliverKey)(agent, key),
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
const KNOWN_FEATURES = new Set(Object.keys(settings_1.DEFAULT_FEATURES));
let warned = false;
function whenOn(feature, action) {
    return () => {
        if ((0, settings_1.featureOn)(feature)) {
            action();
        }
        else {
            (0, log_1.alert)(`The ${feature} feature is off`);
        }
    };
}
function handle(payload) {
    if (!(0, agents_1.isPayload)(payload)) {
        (0, log_1.warnOnce)(`payload:${(0, agents_1.payloadProblem)(payload)}`, `ignored a malformed message: ${(0, agents_1.payloadProblem)(payload)}`);
        return;
    }
    if (payload.state === 'ended') {
        agents_1.agents.delete(payload.id);
        (0, notify_1.withdraw)(payload.id);
    }
    else {
        const previous = agents_1.agents.get(payload.id);
        const state = payload.state;
        const agent = {
            ...payload,
            state,
            since: previous !== undefined && previous.state === state
                ? previous.since
                : payload.at,
            heardAt: Date.now(),
        };
        agents_1.agents.set(agent.id, agent);
        if (previous?.state !== state) {
            (0, notify_1.notifyEntered)(agent, previous, notifyHandlers);
        }
    }
    refresh();
}
function pilotShowPanel(root) {
    const spoon = Object.entries(hs.spoons).find(([key]) => key === 'PiPilot')?.[1];
    if (typeof spoon !== 'object' || spoon === null || !('showPanel' in spoon)) {
        return;
    }
    if (isShowPanel(spoon.showPanel)) {
        spoon.showPanel(root);
    }
}
function isShowPanel(value) {
    return typeof value === 'function';
}
function focus(id) {
    const agent = agents_1.agents.get(id);
    if (agent === undefined) {
        return;
    }
    if (agent.source === 'pilot') {
        pilotShowPanel(agent.cwd);
        return;
    }
    (0, windows_1.focusAgent)(agent);
    (0, notify_1.withdraw)(id);
    markSeen(agent);
    refresh();
}
function markSeen(agent) {
    if (agent.state === 'done') {
        agent.state = 'idle';
        agent.since = Date.now();
    }
}
function focusWaiting() {
    const target = (0, agents_1.inState)('waiting').at(0) ?? (0, agents_1.inState)('done').at(-1);
    if (target === undefined) {
        (0, log_1.alert)('No agent is waiting');
        return;
    }
    focus(target.id);
}
function chooseSession() {
    (0, chooser_1.chooseAgent)((id, alternate) => {
        const agent = agents_1.agents.get(id);
        if (agent === undefined) {
            return;
        }
        if (alternate) {
            (0, clip_1.sendClipboardTo)(agent);
        }
        else {
            focus(id);
        }
    });
}
const URL_NAME = 'pi';
const urlActions = new Map([
    ['focusWaiting', () => pi.bindings.focusWaiting()],
    ['chooseSession', () => pi.bindings.chooseSession()],
]);
function handleUrl(_name, params) {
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
        (0, log_1.alert)(`Unknown Pi action: ${action}`);
        return;
    }
    run();
}
function checkSeen() {
    let changed = false;
    for (const agent of (0, agents_1.inState)('done')) {
        if ((0, windows_1.isInView)(agent)) {
            markSeen(agent);
            changed = true;
        }
    }
    if (changed || agents_1.agents.size > 0) {
        refresh();
    }
}
function warnUnsupported() {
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
        (0, log_1.warn)(`ignored unsupported settings: ${ignored.join(', ')}`);
    }
}
function sweep() {
    const cutoff = Date.now() - pi.staleAfterMinutes * settings_1.MINUTE_MS;
    for (const [id, agent] of agents_1.agents) {
        const silent = (agent.state === 'working' || agent.state === 'waiting') &&
            agent.heardAt < cutoff;
        if (silent || !(0, liveness_1.isAlive)(agent.pid)) {
            agents_1.agents.delete(id);
        }
    }
}
function isBusy() {
    return (0, agents_1.inState)('working').length + (0, agents_1.inState)('waiting').length > 0;
}
function refresh() {
    sweep();
    (0, notify_1.withdrawResolved)(agents_1.agents);
    (0, awake_1.updateAwake)(isBusy());
    (0, menu_1.renderMenu)();
}
function onTick() {
    (0, windows_1.syncFocusWatcher)(onTerminalFocus);
    (0, tmux_1.queryServers)([...agents_1.agents.values()].filter((agent) => agent.state === 'waiting' || agent.state === 'done'), checkSeen);
    (0, liveness_1.queryAlive)([...agents_1.agents.values()].map((agent) => agent.pid), refresh);
    checkSeen();
}
function onTerminalFocus() {
    (0, tmux_1.queryServers)(agents_1.agents.values(), checkSeen);
    checkSeen();
}
function reload() {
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
function start() {
    warnUnsupported();
    if ((0, settings_1.featureOn)('focus')) {
        (0, menu_1.createMenu)({ focus, reload, isBusy });
    }
    tick ??= hs.timer.doEvery(TICK_SECONDS, onTick);
    (0, power_1.startPower)(onTick);
    hs.urlevent.bind(URL_NAME, handleUrl);
    (0, windows_1.syncFocusWatcher)(onTerminalFocus);
    refresh();
    return pi;
}
function stop() {
    tick?.stop();
    tick = null;
    (0, windows_1.stopFocusWatcher)();
    (0, power_1.stopPower)();
    hs.urlevent.bind(URL_NAME, null);
    (0, tmux_1.forgetServers)();
    (0, liveness_1.forgetLiveness)();
    (0, chooser_1.closeChooser)();
    (0, notify_1.withdrawAll)();
    (0, menu_1.destroyMenu)();
    (0, awake_1.releaseAwake)();
    return pi;
}
function shutdown() {
    (0, notify_1.withdrawAll)();
    (0, awake_1.releaseAwake)();
    (0, power_1.stopPower)();
    hs.urlevent.bind(URL_NAME, null);
}
module.exports = pi;
