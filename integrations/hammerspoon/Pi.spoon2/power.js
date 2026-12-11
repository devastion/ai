// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isLocked = isLocked;
exports.startPower = startPower;
exports.stopPower = stopPower;
let locked = false;
let listeners = [];
function lock() {
    locked = true;
}
function isLocked() {
    return locked;
}
function startPower(onWake) {
    const wake = () => {
        locked = false;
        onWake();
    };
    listeners = [
        ['screensDidLock', lock],
        ['screensDidUnlock', wake],
        ['systemDidWake', wake],
    ];
    for (const [event, listener] of listeners) {
        hs.power.on(event, listener);
    }
}
function stopPower() {
    for (const [event, listener] of listeners) {
        hs.power.off(event, listener);
    }
    listeners = [];
    locked = false;
}
