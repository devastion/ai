// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hidePanel = hidePanel;
exports.showPanel = showPanel;
exports.togglePanel = togglePanel;
exports.panelSettled = panelSettled;
exports.refreshPanel = refreshPanel;
exports.destroyPanel = destroyPanel;
const format_js_1 = require("./format.js");
const settings_js_1 = require("./settings.js");
const webpanel_js_1 = require("./webpanel.js");
const RENDER_SECONDS = 0.15;
const PANEL_WIDTH = 440;
const PANEL_HEIGHT = 300;
const PANEL_MARGIN = 16;
const PANEL_TOP = 40;
const PANEL_COLUMNS = 56;
const TEXT_LENGTH = 110;
let panel = null;
let panelProcess = null;
let panelPinned = false;
let hideTimer = null;
let renderTimer = null;
function cancelHide() {
    hideTimer?.stop();
    hideTimer = null;
}
function scheduleHide() {
    if (panelPinned) {
        return;
    }
    cancelHide();
    hideTimer = hs.timer.doAfter((0, settings_js_1.settings)().panelSeconds, hidePanel);
}
function hidePanel() {
    cancelHide();
    panelProcess = null;
    (0, webpanel_js_1.hideWebPanel)();
    panel?.hide();
}
function togglePin() {
    panelPinned = !panelPinned;
    if (panelPinned) {
        cancelHide();
    }
    else if (panelProcess !== null && !panelProcess.busy) {
        scheduleHide();
    }
    scheduleRender();
}
function showPanel(process) {
    if (!(0, settings_js_1.featureOn)('panel')) {
        return;
    }
    cancelHide();
    panelProcess = process;
    if ((0, webpanel_js_1.webPanelEnabled)()) {
        (0, webpanel_js_1.showWebPanel)(process, panelPinned, { pin: togglePin, hide: hidePanel });
        return;
    }
    if (panel === null) {
        panel = hs.canvas.create({ x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT });
        panel.canvasMouseEvents(false, true, false, false);
        panel.mouseCallback((_canvas, message) => {
            if (message === 'mouseUp') {
                togglePin();
            }
        });
    }
    const screen = hs.screen.main()?.frame;
    if (screen !== undefined && screen !== null) {
        panel.setTopLeft({
            x: screen.x + screen.w - PANEL_WIDTH - PANEL_MARGIN,
            y: screen.y + PANEL_TOP,
        });
    }
    scheduleRender();
    panel.show();
}
function togglePanel(target) {
    if (panelProcess !== null) {
        hidePanel();
        return;
    }
    if (target !== undefined) {
        showPanel(target);
    }
}
function panelSettled(process) {
    if (panelProcess === process) {
        scheduleHide();
    }
}
function refreshPanel() {
    if (panelProcess !== null) {
        scheduleRender();
    }
}
function scheduleRender() {
    if (renderTimer !== null) {
        return;
    }
    renderTimer = hs.timer.doAfter(RENDER_SECONDS, () => {
        renderTimer = null;
        render();
    });
}
function panelText(process) {
    const status = process.statusText();
    const header = `${(0, format_js_1.basename)(process.root)}  ·  ${process.displayState}${panelPinned ? '  (pinned)' : ''}${status === '' ? '' : `  ·  ${status}`}`;
    const reply = process.reply
        .split('\n')
        .flatMap((line) => (0, format_js_1.wrapLine)(line, PANEL_COLUMNS))
        .slice(-(0, settings_js_1.settings)().panelLines);
    const lines = [
        header,
        `› ${(0, format_js_1.truncate)(process.lastPrompt, TEXT_LENGTH)}`,
        ...process.tools
            .slice(-3)
            .map((tool) => `▸ ${(0, format_js_1.truncate)(tool, TEXT_LENGTH)}`),
        '',
        ...reply,
        ...[...process.widgets.values()].flat(),
    ];
    if (process.errorText !== undefined) {
        lines.push(`error: ${(0, format_js_1.truncate)(process.errorText, TEXT_LENGTH)}`);
    }
    return lines.join('\n');
}
function render() {
    if (panelProcess !== null && (0, webpanel_js_1.webPanelEnabled)()) {
        (0, webpanel_js_1.renderWebPanel)(panelProcess, panelPinned);
        return;
    }
    if (panel === null || panelProcess === null) {
        return;
    }
    panel.replaceElements([
        {
            type: 'rectangle',
            action: 'fill',
            fillColor: { red: 0.08, green: 0.08, blue: 0.1, alpha: 0.92 },
            roundedRectRadii: { xRadius: 12, yRadius: 12 },
            frame: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
        },
        {
            type: 'text',
            text: panelText(panelProcess),
            textFont: 'Menlo',
            textSize: 12,
            textColor: { red: 1, green: 1, blue: 1, alpha: 1 },
            frame: { x: 14, y: 12, w: PANEL_WIDTH - 28, h: PANEL_HEIGHT - 24 },
        },
    ]);
}
function destroyPanel() {
    renderTimer?.stop();
    renderTimer = null;
    hidePanel();
    (0, webpanel_js_1.destroyWebPanel)();
    panel?.destroy();
    panel = null;
}
