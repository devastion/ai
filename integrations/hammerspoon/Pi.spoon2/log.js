// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.warn = warn;
exports.error = error;
exports.warnOnce = warnOnce;
exports.alert = alert;
const LOG = '[Pi]';
const ALERT_SECONDS = 1.5;
const reported = new Set();
function warn(message) {
    console.warn(`${LOG} ${message}`);
}
function error(message) {
    console.error(`${LOG} ${message}`);
}
function warnOnce(key, message) {
    if (reported.has(key)) {
        return;
    }
    reported.add(key);
    warn(message);
}
function alert(message) {
    hs.ui.alert(message).duration(ALERT_SECONDS).show();
}
