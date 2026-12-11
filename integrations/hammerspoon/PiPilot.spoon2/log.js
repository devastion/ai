// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOG = void 0;
exports.log = log;
exports.logError = logError;
exports.alertUser = alertUser;
exports.LOG = '[PiPilot]';
function log(message) {
    console.log(`${exports.LOG} ${message}`);
}
function logError(error) {
    console.error(`${exports.LOG} ${String(error)}`);
}
function alertUser(message) {
    hs.ui.alert(message).show();
}
