// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deliverText = deliverText;
exports.deliverReply = deliverReply;
exports.deliverKey = deliverKey;
const agents_1 = require("./agents");
const clipboard_1 = require("./clipboard");
const log_1 = require("./log");
const tmux_1 = require("./tmux");
const permissions_1 = require("./permissions");
const windows_1 = require("./windows");
const PASTE_DELAY_SECONDS = 0.3;
const FOCUS_TIMEOUT_SECONDS = 1;
function target() {
    const terminal = [...agents_1.agents.values()].filter((agent) => agent.source !== 'pilot');
    return (terminal.find((agent) => (0, windows_1.isInView)(agent)) ??
        terminal.toSorted((a, b) => b.heardAt - a.heardAt).at(0));
}
const KEY_NAMES = {
    Enter: 'return',
    Escape: 'escape',
};
function pasteWithKeyboard(text, submit) {
    const saved = (0, clipboard_1.snapshotClipboard)();
    hs.pasteboard.writeString(text);
    hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
        hs.eventtap.keyStroke(['cmd'], 'v');
        if (submit) {
            hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
                hs.eventtap.keyStroke([], KEY_NAMES.Enter);
            });
        }
        hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
            (0, clipboard_1.restoreClipboard)(saved);
        });
    });
}
async function focusedOrRefuse(agent, label) {
    if (await (0, clipboard_1.waitUntil)(FOCUS_TIMEOUT_SECONDS, () => (0, windows_1.isFocusedAgent)(agent))) {
        return true;
    }
    (0, log_1.alert)(`Could not bring ${(0, agents_1.basename)(agent.cwd)} forward: not sending the ${label}`);
    return false;
}
async function pasteIntoTmux(agent, text) {
    if (!(0, tmux_1.isTmuxAgent)(agent)) {
        return false;
    }
    const file = `${hs.fs.tempDirectory()}/pi-send-${Date.now()}.txt`;
    if (!hs.fs.write(file, text)) {
        return false;
    }
    try {
        return await (0, tmux_1.pasteIntoPane)(agent, file);
    }
    finally {
        hs.fs.deletePath(file);
    }
}
async function deliverText(text, label, chosen) {
    if (text.trim() === '') {
        (0, log_1.alert)(`Nothing to send: the ${label} is empty`);
        return;
    }
    const agent = chosen ?? target();
    if (agent === undefined) {
        (0, log_1.alert)('No agent to send to');
        return;
    }
    if (agent.source === 'pilot') {
        (0, log_1.alert)('PiPilot projects have no terminal to send to');
        return;
    }
    const name = (0, agents_1.basename)(agent.cwd);
    if (agent.state === 'working' || agent.state === 'waiting') {
        (0, log_1.alert)(`${name} is ${agent.state}: not sending the ${label}`);
        return;
    }
    (0, windows_1.focusAgent)(agent);
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        if (await pasteIntoTmux(agent, text)) {
            (0, log_1.alert)(`Sent the ${label} to ${name}`);
        }
        else {
            (0, log_1.error)(`tmux paste into ${agent.tmuxPane} failed`);
            (0, log_1.alert)(`Could not send the ${label} to ${name}`);
        }
        return;
    }
    if (!(await focusedOrRefuse(agent, label)) || !(0, permissions_1.keyboardReady)()) {
        return;
    }
    pasteWithKeyboard(text, false);
    (0, log_1.alert)(`Sent the ${label} to ${name}`);
}
async function deliverReply(agent, text) {
    if (text.trim() === '') {
        (0, log_1.alert)('Nothing to send: the reply is empty');
        return;
    }
    const name = (0, agents_1.basename)(agent.cwd);
    (0, windows_1.focusAgent)(agent);
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        const sent = (await pasteIntoTmux(agent, text)) && (await (0, tmux_1.sendKeys)(agent, ['Enter']));
        if (!sent) {
            (0, log_1.error)(`tmux reply into ${agent.tmuxPane} failed`);
        }
        (0, log_1.alert)(sent
            ? `Sent the reply to ${name}`
            : `Could not send the reply to ${name}`);
        return;
    }
    if (!(await focusedOrRefuse(agent, 'reply')) || !(0, permissions_1.keyboardReady)()) {
        return;
    }
    pasteWithKeyboard(text, true);
    (0, log_1.alert)(`Sent the reply to ${name}`);
}
async function deliverKey(agent, key) {
    const name = (0, agents_1.basename)(agent.cwd);
    (0, windows_1.focusAgent)(agent);
    if ((0, tmux_1.isTmuxAgent)(agent)) {
        if (!(await (0, tmux_1.sendKeys)(agent, [key]))) {
            (0, log_1.error)(`tmux ${key} into ${agent.tmuxPane} failed`);
            (0, log_1.alert)(`Could not answer ${name}`);
        }
        return;
    }
    if (!(await focusedOrRefuse(agent, 'answer')) || !(0, permissions_1.keyboardReady)()) {
        return;
    }
    hs.eventtap.keyStroke([], KEY_NAMES[key]);
}
