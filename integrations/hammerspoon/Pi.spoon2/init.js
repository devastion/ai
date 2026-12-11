// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
const LOG = '[Pi]';
const MINUTE_MS = 60_000;
const SWEEP_SECONDS = 60;
// What the menu shows per state, most urgent first.
const STATE_ORDER = [
    'waiting',
    'working',
    'done',
    'idle',
];
const STATE_SYMBOLS = {
    waiting: '!',
    working: '…',
    done: '✓',
    idle: '·',
};
const SLEEP_TYPE = 'systemIdle';
const STATES = new Set([...STATE_ORDER, 'ended']);
const agents = new Map();
let menu = null;
let sweeper = null;
/** When the current awake period began, or null while the Mac may sleep. */
let awakeSince = null;
/** Set when the awake cap ran out; cleared once no agent is active, so the next run gets a fresh cap. */
let capped = false;
let warned = false;
const pi = {
    /** Which features run. Others an older config names are ignored, with one warning. */
    features: { focus: true, awake: true },
    /** Terminal bundle ids, in order; focusing an agent activates the first one running. */
    terminals: ['com.mitchellh.ghostty'],
    /** The longest the Spoon keeps the Mac awake in one go. */
    awakeCapMinutes: 120,
    /** An agent not heard from for this long is dropped (a working agent re-sends its state every 5 minutes). */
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
function basename(path) {
    return path.replace(/\/+$/, '').split('/').pop() ?? path;
}
function optionalString(value) {
    return value === undefined || typeof value === 'string';
}
function isPayload(value) {
    return (typeof value === 'object' &&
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
        optionalString('tmuxBin' in value ? value.tmuxBin : undefined));
}
/** Receives one message from the hammerspoon extension. */
function handle(payload) {
    if (!isPayload(payload)) {
        console.warn(`${LOG} ignored a malformed message`);
        return;
    }
    if (payload.state === 'ended') {
        agents.delete(payload.id);
    }
    else {
        const previous = agents.get(payload.id);
        agents.set(payload.id, {
            ...payload,
            state: payload.state,
            since: previous !== undefined && previous.state === payload.state
                ? previous.since
                : payload.at,
            heardAt: Date.now(),
        });
    }
    refresh();
}
/** Brings the agent's terminal forward and, in tmux, switches the most recent client to its pane. */
function focus(id) {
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
    if (agent.tmuxBin !== undefined &&
        agent.tmuxSocket !== undefined &&
        agent.tmuxPane !== undefined) {
        hs.task
            .runAsync(agent.tmuxBin, [
            '-S',
            agent.tmuxSocket,
            'switch-client',
            '-t',
            agent.tmuxPane,
        ])
            .catch((error) => {
            console.error(`${LOG} tmux switch-client failed: ${String(error)}`);
        });
    }
    if (agent.state === 'done') {
        // Seen: the same change the tmux status hook makes when the window is selected.
        agent.state = 'idle';
        agent.since = Date.now();
        refresh();
    }
}
/** The agents in `state`, the longest in it first. */
function inState(state) {
    return [...agents.values()]
        .filter((agent) => agent.state === state)
        .toSorted((a, b) => a.since - b.since);
}
/** Focuses the agent that has waited longest for the user, else the one that finished last. */
function focusWaiting() {
    const target = inState('waiting').at(0) ?? inState('done').at(-1);
    if (target === undefined) {
        hs.ui.alert('No agent is waiting').show();
        return;
    }
    focus(target.id);
}
/** The Spoon binds no hotkeys; this accepts the `hotkeys` option of `hs.spoons.use()` so an older config still loads. */
function bindHotkeys(mapping) {
    if (typeof mapping === 'object' &&
        mapping !== null &&
        Object.keys(mapping).length > 0) {
        console.warn(`${LOG} binds no hotkeys; ignored: ${Object.keys(mapping).join(', ')}. Bind focusWaiting() yourself.`);
    }
    return pi;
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
        console.warn(`${LOG} ignored unsupported settings: ${ignored.join(', ')}`);
    }
}
function sweep() {
    const cutoff = Date.now() - pi.staleAfterMinutes * MINUTE_MS;
    for (const [id, agent] of agents) {
        if (agent.heardAt < cutoff) {
            agents.delete(id);
        }
    }
}
function setAwake(active) {
    if (!active) {
        capped = false;
    }
    const overCap = awakeSince !== null &&
        Date.now() - awakeSince > pi.awakeCapMinutes * MINUTE_MS;
    if (overCap) {
        capped = true;
        console.log(`${LOG} the Mac may sleep again: the ${pi.awakeCapMinutes}-minute awake cap ran out`);
    }
    const want = active && pi.features.awake && !capped;
    if (want && awakeSince === null) {
        hs.power.preventSleep(SLEEP_TYPE);
        awakeSince = Date.now();
    }
    else if (!want && awakeSince !== null) {
        hs.power.allowSleep(SLEEP_TYPE);
        awakeSince = null;
    }
}
function menuItems() {
    const sorted = [...agents.values()].toSorted((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
        a.since - b.since);
    const items = sorted.map((agent) => ({
        title: `${STATE_SYMBOLS[agent.state]}  ${basename(agent.cwd)}  ${agent.state}`,
        tooltip: agent.cwd,
        fn: () => {
            focus(agent.id);
        },
    }));
    if (awakeSince !== null) {
        items.push({ title: '-' }, { title: 'Keeping the Mac awake', disabled: true });
    }
    return items;
}
function refresh() {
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
/** Starts the menu bar item (with the focus feature) and the stale-agent sweep. Safe to call twice. */
function start() {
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
/** Removes the menu bar item, stops the sweep and lets the Mac sleep. Safe to call twice. */
function stop() {
    menu?.destroy();
    menu = null;
    sweeper?.stop();
    sweeper = null;
    setAwake(false);
    return pi;
}
/** Releases the sleep assertion, which would otherwise outlast the config. */
function shutdown() {
    setAwake(false);
}
module.exports = pi;
