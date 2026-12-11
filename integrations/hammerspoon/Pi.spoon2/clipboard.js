// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.snapshotClipboard = snapshotClipboard;
exports.restoreClipboard = restoreClipboard;
exports.waitUntil = waitUntil;
const POLL_SECONDS = 0.02;
const DYNAMIC_PREFIX = 'dyn.';
const TRANSIENT_TYPE = 'org.nspasteboard.TransientType';
function snapshotClipboard() {
    const types = hs.pasteboard.types();
    const stable = types.filter((type) => !type.startsWith(DYNAMIC_PREFIX));
    if (stable.length === 0) {
        return types.length === 0 ? [] : hs.pasteboard.readItems();
    }
    return hs.pasteboard.readItems({ types: stable });
}
function restoreClipboard(items) {
    if (items.length === 0) {
        hs.pasteboard.clear();
        return;
    }
    const marked = items.map((item, index) => index === 0 ? { ...item, [TRANSIENT_TYPE]: new Uint8Array() } : item);
    if (!hs.pasteboard.writeItems(marked)) {
        hs.pasteboard.writeItems(items);
    }
}
function waitUntil(timeoutSeconds, check) {
    return new Promise((resolve) => {
        let waited = 0;
        const timer = hs.timer.doEvery(POLL_SECONDS, () => {
            waited += POLL_SECONDS;
            const ok = check();
            if (ok || waited >= timeoutSeconds) {
                timer.stop();
                resolve(ok);
            }
        });
    });
}
