// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MINUTE_MS = exports.DEFAULT_FEATURES = void 0;
exports.bindSettings = bindSettings;
exports.settings = settings;
exports.featureOn = featureOn;
exports.DEFAULT_FEATURES = {
    notify: true,
    focus: true,
    awake: true,
    clip: true,
    ocr: true,
};
exports.MINUTE_MS = 60_000;
let bound;
function bindSettings(settings) {
    bound = settings;
}
function settings() {
    if (bound === undefined) {
        throw new Error('settings are not bound');
    }
    return bound;
}
function featureOn(name) {
    return settings().features[name] ?? exports.DEFAULT_FEATURES[name];
}
