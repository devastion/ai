// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMenu = createMenu;
exports.renderMenu = renderMenu;
exports.destroyMenu = destroyMenu;
const format_js_1 = require("./format.js");
const log_js_1 = require("./log.js");
const settings_js_1 = require("./settings.js");
const PRIORITY = [
    'waiting-ui',
    'retrying',
    'compacting',
    'running',
    'starting',
    'idle',
];
const SYMBOLS = {
    'waiting-ui': '!',
    retrying: '↻',
    compacting: '⇣',
    running: '…',
    starting: '…',
    idle: '·',
    dead: '',
};
let menu = null;
let actions = null;
function menuItems() {
    const current = actions;
    if (current === null) {
        return [];
    }
    const live = current
        .processes()
        .toSorted((a, b) => a.root.localeCompare(b.root));
    const items = live.flatMap((process) => process.displayState === 'waiting-ui'
        ? [
            {
                title: `⚠ ${(0, format_js_1.basename)(process.root)} is waiting for your answer`,
                disabled: true,
            },
        ]
        : []);
    for (const process of live) {
        items.push({
            title: `${(0, format_js_1.basename)(process.root)}  ${process.displayState}${process.statusText() === '' ? '' : ` · ${process.statusText()}`}`,
            tooltip: process.root,
            menu: [
                {
                    title: 'Abort',
                    fn: () => {
                        process.abort().catch(log_js_1.logError);
                    },
                },
                {
                    title: 'New session',
                    fn: () => {
                        process.newSession().catch(log_js_1.logError);
                    },
                },
                {
                    title: 'Show panel',
                    fn: () => {
                        current.showPanel(process);
                    },
                },
                {
                    title: 'Sessions…',
                    fn: () => {
                        current.sessions(process);
                    },
                },
                {
                    title: 'Stop process',
                    fn: () => {
                        process.stop((0, settings_js_1.settings)().stopGraceSeconds);
                    },
                },
            ],
        });
    }
    if (items.length > 0) {
        items.push({ title: '-' }, { title: 'Prompt…', fn: current.prompt });
    }
    return items;
}
function createMenu(menuActions) {
    if (menu !== null) {
        return;
    }
    actions = menuActions;
    menu = hs.menubar.create(true);
    menu.setMenu(menuItems);
}
function renderMenu(live) {
    if (menu === null) {
        return;
    }
    const top = PRIORITY.find((state) => live.some((process) => process.displayState === state));
    if (top === undefined) {
        menu.hide();
        return;
    }
    menu.title = `π${SYMBOLS[top]}`;
    menu.setTooltip(`Pi: ${live.length} project${live.length === 1 ? '' : 's'}`);
    menu.show();
}
function destroyMenu() {
    menu?.destroy();
    menu = null;
    actions = null;
}
