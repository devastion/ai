// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.screenReady = screenReady;
exports.keyboardReady = keyboardReady;
const log_1 = require("./log");
function screenReady() {
    if (hs.permissions.checkScreenRecording()) {
        return true;
    }
    hs.permissions.requestScreenRecording();
    (0, log_1.alert)('Hammerspoon needs Screen Recording permission to capture text');
    return false;
}
function keyboardReady() {
    if (!hs.permissions.checkAccessibility()) {
        hs.permissions.requestAccessibility();
        (0, log_1.alert)('Hammerspoon needs Accessibility permission to type for you');
        return false;
    }
    if (!hs.permissions.checkEventPosting()) {
        hs.permissions.requestEventPosting();
        (0, log_1.alert)('Hammerspoon needs permission to post keyboard events');
        return false;
    }
    return true;
}
