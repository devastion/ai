// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deliverText = deliverText;
const agents_1 = require("./agents");
const clipboard_1 = require("./clipboard");
const log_1 = require("./log");
const tmux_1 = require("./tmux");
const windows_1 = require("./windows");
const PASTE_DELAY_SECONDS = 0.3;
const FOCUS_TIMEOUT_SECONDS = 1;
function target() {
    return ([...agents_1.agents.values()].find((agent) => (0, windows_1.isInView)(agent)) ?? (0, agents_1.mostRecentlyHeard)());
}
function pasteWithKeyboard(text) {
    const saved = (0, clipboard_1.snapshotClipboard)();
    hs.pasteboard.writeString(text);
    hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
        hs.eventtap.keyStroke(['cmd'], 'v');
        hs.timer.doAfter(PASTE_DELAY_SECONDS, () => {
            (0, clipboard_1.restoreClipboard)(saved);
        });
    });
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
async function deliverText(text, label) {
    if (text.trim() === '') {
        (0, log_1.alert)(`Nothing to send: the ${label} is empty`);
        return;
    }
    const agent = target();
    if (agent === undefined) {
        (0, log_1.alert)('No agent to send to');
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
    if (!(await (0, clipboard_1.waitUntil)(FOCUS_TIMEOUT_SECONDS, () => (0, windows_1.isFocusedAgent)(agent)))) {
        (0, log_1.alert)(`Could not bring ${name} forward: not sending the ${label}`);
        return;
    }
    pasteWithKeyboard(text);
    (0, log_1.alert)(`Sent the ${label} to ${name}`);
}
