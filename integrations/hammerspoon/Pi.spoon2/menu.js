// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMenu = createMenu;
exports.destroyMenu = destroyMenu;
exports.renderMenu = renderMenu;
const agents_1 = require("./agents");
const awake_1 = require("./awake");
const settings_1 = require("./settings");
const STATE_ICONS = {
    waiting: 'exclamationmark.circle.fill',
    working: 'circle.lefthalf.filled',
    done: 'checkmark.circle.fill',
    idle: 'circle',
};
const AWAKE_MODES = ['auto', 'on', 'off'];
let item = null;
let actions = null;
function ageText(sinceMs) {
    const minutes = Math.floor((Date.now() - sinceMs) / settings_1.MINUTE_MS);
    return minutes < 1 ? '<1m' : `${minutes}m`;
}
function menuItems() {
    const current = actions;
    if (current === null) {
        return [];
    }
    const rows = (0, agents_1.sortedAgents)().map((agent) => ({
        title: `${agents_1.STATE_SYMBOLS[agent.state]}  ${(0, agents_1.basename)(agent.cwd)}  ${agent.state} ${ageText(agent.since)}`,
        tooltip: agent.cwd,
        fn: () => {
            current.focus(agent.id);
        },
    }));
    if (rows.length > 0) {
        rows.push({ title: '-' });
    }
    if ((0, settings_1.featureOn)('awake')) {
        rows.push({
            title: `Keep awake  ${(0, awake_1.awakeSummary)()}`,
            menu: AWAKE_MODES.map((mode) => ({
                title: mode[0]?.toUpperCase() + mode.slice(1),
                checked: (0, awake_1.currentAwakeMode)() === mode,
                fn: () => {
                    (0, awake_1.setAwakeMode)(mode, current.isBusy());
                },
            })),
        });
    }
    rows.push({
        title: 'Open Console',
        fn: () => {
            hs.openConsole();
        },
    }, { title: 'Reload', fn: current.reload });
    return rows;
}
function createMenu(menuActions) {
    actions = menuActions;
    if (item === null) {
        item = hs.menubar.create(true);
        item.setMenu(menuItems);
    }
}
function destroyMenu() {
    item?.destroy();
    item = null;
}
function renderMenu() {
    if (item === null) {
        return;
    }
    const states = new Set([...agents_1.agents.values()].map((agent) => agent.state));
    const top = agents_1.STATE_ORDER.find((state) => states.has(state));
    if (top === undefined) {
        item.hide();
        return;
    }
    const waiting = [...agents_1.agents.values()].filter((agent) => agent.state === 'waiting').length;
    const icon = HSImage.fromSymbol(STATE_ICONS[top]);
    item.setIcon(icon);
    item.title =
        icon === null
            ? `π${agents_1.STATE_SYMBOLS[top]}`
            : top === 'waiting'
                ? String(waiting)
                : '';
    item.setTooltip(`${agents_1.agents.size} agent${agents_1.agents.size === 1 ? '' : 's'}, most urgent: ${top}`);
    item.show();
}
