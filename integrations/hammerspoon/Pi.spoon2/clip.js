// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendClipboardText = sendClipboardText;
exports.sendClipboardTo = sendClipboardTo;
exports.sendSelection = sendSelection;
const clipboard_1 = require("./clipboard");
const deliver_1 = require("./deliver");
const permissions_1 = require("./permissions");
const COPY_TIMEOUT_SECONDS = 0.5;
const RELEASE_TIMEOUT_SECONDS = 1;
const IDLE_MODIFIER = /^(caps|fn)/i;
let sending = false;
function modifiersReleased() {
    return !hs.eventtap
        .currentModifiers()
        .some((modifier) => !IDLE_MODIFIER.test(modifier));
}
function sendClipboardText() {
    void (0, deliver_1.deliverText)(hs.pasteboard.readString() ?? '', 'clipboard');
}
function sendClipboardTo(agent) {
    void (0, deliver_1.deliverText)(hs.pasteboard.readString() ?? '', 'clipboard', agent);
}
async function sendSelection() {
    if (sending || !(0, permissions_1.keyboardReady)()) {
        return;
    }
    sending = true;
    try {
        await (0, clipboard_1.waitUntil)(RELEASE_TIMEOUT_SECONDS, modifiersReleased);
        const previousText = hs.pasteboard.readString() ?? '';
        const previousItems = (0, clipboard_1.snapshotClipboard)();
        const before = hs.pasteboard.changeCount;
        hs.eventtap.keyStroke(['cmd'], 'c');
        const copied = await (0, clipboard_1.waitUntil)(COPY_TIMEOUT_SECONDS, () => hs.pasteboard.changeCount !== before);
        if (!copied) {
            await (0, deliver_1.deliverText)(previousText, 'clipboard');
            return;
        }
        const selection = hs.pasteboard.readString() ?? '';
        (0, clipboard_1.restoreClipboard)(previousItems);
        await (0, deliver_1.deliverText)(selection === '' ? previousText : selection, selection === '' ? 'clipboard' : 'selection');
    }
    finally {
        sending = false;
    }
}
