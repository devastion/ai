// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.releaseAwake = releaseAwake;
exports.updateAwake = updateAwake;
exports.setAwakeMode = setAwakeMode;
exports.awakeSummary = awakeSummary;
exports.currentAwakeMode = currentAwakeMode;
const log_1 = require("./log");
const settings_1 = require("./settings");
const SLEEP_TYPE = 'systemIdle';
let mode = 'auto';
let held = false;
let elsewhere = false;
let busySince = null;
let capped = false;
function hold() {
    if (held && !hs.power.isSleepPrevented(SLEEP_TYPE)) {
        held = false;
    }
    if (held) {
        return;
    }
    elsewhere = hs.power.isSleepPrevented(SLEEP_TYPE);
    if (!elsewhere) {
        held = hs.power.preventSleep(SLEEP_TYPE);
    }
}
function releaseAwake() {
    elsewhere = false;
    if (held) {
        hs.power.allowSleep(SLEEP_TYPE);
        held = false;
    }
}
function updateAwake(busy) {
    if (!busy) {
        capped = false;
        busySince = null;
    }
    else if (busySince === null) {
        busySince = Date.now();
    }
    const overCap = busySince !== null &&
        Date.now() - busySince > (0, settings_1.settings)().awakeCapMinutes * settings_1.MINUTE_MS;
    if (overCap && !capped) {
        capped = true;
        (0, log_1.warn)(`the Mac may sleep again: the ${(0, settings_1.settings)().awakeCapMinutes}-minute awake cap ran out`);
    }
    const want = (0, settings_1.featureOn)('awake') &&
        (mode === 'on' || (mode === 'auto' && busy && !capped));
    if (want) {
        hold();
    }
    else {
        releaseAwake();
    }
}
function setAwakeMode(next, busy) {
    mode = next;
    capped = false;
    busySince = null;
    updateAwake(busy);
}
function awakeSummary() {
    const status = held ? ' · holding' : elsewhere ? ' · held elsewhere' : '';
    return `${mode[0]?.toUpperCase() ?? ''}${mode.slice(1)}${status}`;
}
function currentAwakeMode() {
    return mode;
}
