// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.askText = askText;
exports.queueDialog = queueDialog;
exports.ask = ask;
const log_js_1 = require("./log.js");
const format_js_1 = require("./format.js");
const webpanel_js_1 = require("./webpanel.js");
const DIALOG_METHODS = new Set(['select', 'confirm', 'input', 'editor']);
function askText(spec) {
    if ((0, webpanel_js_1.webPanelEnabled)() &&
        spec.choices === undefined &&
        spec.timeoutMs === undefined) {
        return (0, webpanel_js_1.askMultiline)(spec);
    }
    return ask(spec);
}
let dialogTail = Promise.resolve();
let openAsk = null;
function queueDialog(process, request) {
    if (!DIALOG_METHODS.has(request.method)) {
        return;
    }
    dialogTail = dialogTail.then(() => dialog(process, request)).catch(log_js_1.logError);
}
async function dialog(process, request) {
    const timeoutMs = typeof request.timeout === 'number' ? request.timeout : undefined;
    if (request.method === 'confirm') {
        const answer = await ask({
            placeholder: `${(0, format_js_1.text)(request.title)} ${(0, format_js_1.text)(request.message)}`,
            choices: ['Yes', 'No'],
            timeoutMs,
        });
        process.answer(request.id, answer === null ? { cancelled: true } : { confirmed: answer === 'Yes' });
        return;
    }
    const options = Array.isArray(request.options)
        ? request.options.flatMap((option) => typeof option === 'string' ? [option] : [])
        : undefined;
    const spec = {
        placeholder: (0, format_js_1.text)(request.title),
        choices: request.method === 'select' ? options : undefined,
        prefill: request.method === 'editor' ? (0, format_js_1.text)(request.prefill) : undefined,
        timeoutMs,
    };
    const value = request.method === 'editor' ? await askText(spec) : await ask(spec);
    process.answer(request.id, value === null ? { cancelled: true } : { value });
}
function ask(spec) {
    return new Promise((resolve) => {
        openAsk?.cancel();
        const chooser = hs.chooser.create();
        let timer = null;
        let finished = false;
        const finish = (value) => {
            if (finished) {
                return;
            }
            finished = true;
            timer?.stop();
            if (openAsk === current) {
                openAsk = null;
            }
            chooser.hide();
            resolve(value);
        };
        const current = { cancel: () => finish(null) };
        openAsk = current;
        chooser.placeholder = spec.placeholder;
        chooser.onSelect = (item) => {
            finish(item?.text ?? null);
        };
        chooser.onHide = () => {
            finish(null);
        };
        chooser.setChoices(spec.choices === undefined
            ? (query) => query === '' ? [] : [{ text: query, subText: 'Return sends' }]
            : spec.choices.map((choice) => ({ text: choice })));
        if (spec.prefill !== undefined) {
            chooser.query = spec.prefill;
            chooser.refreshChoices();
        }
        chooser.show();
        if (spec.timeoutMs !== undefined) {
            timer = hs.timer.doAfter(spec.timeoutMs / 1000, () => {
                finish(null);
            });
        }
    });
}
