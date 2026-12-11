// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isInView = isInView;
exports.isFocusedAgent = isFocusedAgent;
exports.focusAgent = focusAgent;
exports.syncFocusWatcher = syncFocusWatcher;
exports.stopFocusWatcher = stopFocusWatcher;
const agents_1 = require("./agents");
const log_1 = require("./log");
const settings_1 = require("./settings");
const tmux_1 = require("./tmux");
let watcher = null;
function terminalBundles(agent) {
    const bundles = [
        ...(agent?.bundleId === undefined ? [] : [agent.bundleId]),
        ...(0, settings_1.settings)().terminals,
    ];
    return [...new Set(bundles)];
}
function allTerminalBundles() {
    const bundles = new Set((0, settings_1.settings)().terminals);
    for (const agent of agents_1.agents.values()) {
        if (agent.bundleId !== undefined) {
            bundles.add(agent.bundleId);
        }
    }
    return bundles;
}
function terminalWindows(agent) {
    return terminalBundles(agent).flatMap((bundle) => (hs.application.matchingBundleID(bundle)?.allWindows ?? []).filter((window) => window.isStandard));
}
function folderLabel(agent) {
    const folder = (0, agents_1.basename)(agent.cwd);
    const shared = [...agents_1.agents.values()].some((other) => other.id !== agent.id &&
        other.cwd !== agent.cwd &&
        (0, agents_1.basename)(other.cwd) === folder);
    return shared
        ? agent.cwd.replace(/\/+$/, '').split('/').slice(-2).join('/')
        : folder;
}
function titleMatches(title, agent) {
    return title?.endsWith(` - ${folderLabel(agent)}`) ?? false;
}
function focusedTerminal(agent) {
    const focused = hs.window.focusedWindow();
    const bundle = focused?.application?.bundleID;
    if (focused === null ||
        bundle === null ||
        bundle === undefined ||
        !terminalBundles(agent).includes(bundle)) {
        return null;
    }
    return focused;
}
function isInView(agent) {
    const focused = focusedTerminal(agent);
    if (focused === null) {
        return false;
    }
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        return (0, tmux_1.paneInView)(agent, focused.title);
    }
    return (titleMatches(focused.title, agent) ||
        !terminalWindows(agent).some((window) => titleMatches(window.title, agent)));
}
function isFocusedAgent(agent) {
    const focused = focusedTerminal(agent);
    if (focused === null) {
        return false;
    }
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        return (0, tmux_1.paneInView)(agent, focused.title);
    }
    return (titleMatches(focused.title, agent) || terminalWindows(agent).length === 1);
}
function launchTerminal(agent) {
    const bundle = terminalBundles(agent).at(0);
    if (bundle === undefined) {
        return;
    }
    hs.application.launchOrFocus(bundle).catch((error_) => {
        (0, log_1.error)(`could not launch ${bundle}: ${String(error_)}`);
    });
}
function bringForward(agent, window) {
    if (window !== undefined) {
        window.focus();
        return;
    }
    const first = terminalWindows(agent).at(0);
    if (first === undefined) {
        launchTerminal(agent);
    }
    else {
        first.application?.activate();
    }
}
function focusAgent(agent) {
    const windows = terminalWindows(agent);
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        const title = (0, tmux_1.paneTitle)(agent);
        bringForward(agent, windows.find((window) => window.title === title));
        void (0, tmux_1.switchToPane)(agent).then((switched) => {
            if (!switched) {
                (0, log_1.error)(`tmux could not switch to ${agent.tmuxPane}`);
            }
        });
        return;
    }
    const match = windows.find((window) => titleMatches(window.title, agent)) ??
        (windows.length === 1 ? windows[0] : undefined);
    bringForward(agent, match);
    if (match === undefined && windows.length > 1) {
        (0, log_1.alert)(`Could not tell which window is ${(0, agents_1.basename)(agent.cwd)}'s`);
    }
}
function syncFocusWatcher(onFocus) {
    const bundles = allTerminalBundles();
    const key = [...bundles].toSorted().join(',');
    if (watcher?.key === key) {
        return;
    }
    stopFocusWatcher();
    const filter = hs.windowfilter.create([...bundles]);
    if (filter === null) {
        return;
    }
    filter.on('windowFocused', onFocus);
    watcher = { filter, key };
}
function stopFocusWatcher() {
    watcher?.filter.pause();
    watcher = null;
}
