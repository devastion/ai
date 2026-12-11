// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.captureText = captureText;
const deliver_1 = require("./deliver");
const log_1 = require("./log");
const permissions_1 = require("./permissions");
const SCREENCAPTURE = '/usr/sbin/screencapture';
let capturing = false;
async function captureText() {
    if (capturing || !(0, permissions_1.screenReady)()) {
        return;
    }
    capturing = true;
    const path = `${hs.fs.tempDirectory()}/pi-ocr-${Date.now()}.png`;
    try {
        await hs.task.runAsync(SCREENCAPTURE, ['-i', '-x', path]);
        if (!hs.fs.exists(path)) {
            return;
        }
        const result = await hs.ocr.recognizeText(path);
        await (0, deliver_1.deliverText)(result.text.trim(), 'captured text');
    }
    catch (error_) {
        (0, log_1.error)(`text capture failed: ${String(error_)}`);
        (0, log_1.alert)('Could not capture text: does Hammerspoon have Screen Recording permission?');
    }
    finally {
        capturing = false;
        if (hs.fs.exists(path)) {
            hs.fs.deletePath(path);
        }
    }
}
