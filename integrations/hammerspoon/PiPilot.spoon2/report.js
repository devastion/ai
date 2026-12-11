// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reportStateOf = reportStateOf;
exports.reportToPi = reportToPi;
const format_js_1 = require("./format.js");
const settings_js_1 = require("./settings.js");
function isHandle(value) {
    return typeof value === 'function';
}
function hasHandle(value) {
    return (typeof value === 'object' &&
        value !== null &&
        'handle' in value &&
        isHandle(value.handle));
}
function piHandle() {
    const spoon = Object.entries(hs.spoons).find(([key]) => key === 'Pi')?.[1];
    return hasHandle(spoon) ? spoon.handle : undefined;
}
function reportStateOf(process) {
    if (process.state === 'dead') {
        return 'ended';
    }
    if (process.displayState === 'waiting-ui') {
        return 'waiting';
    }
    return process.busy ? 'working' : 'idle';
}
function reportToPi(process, state) {
    if (!(0, settings_js_1.settings)().reportToPi || process.pid <= 0) {
        return;
    }
    piHandle()?.({
        id: `pilot:${process.root}`,
        state,
        cwd: process.root,
        pid: process.pid,
        at: Date.now(),
        name: (0, format_js_1.basename)(process.root),
        source: 'pilot',
    });
}
