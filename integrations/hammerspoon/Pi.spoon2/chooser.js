// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chooseAgent = chooseAgent;
exports.closeChooser = closeChooser;
const agents_1 = require("./agents");
const log_1 = require("./log");
let chooser = null;
function chooseAgent(onPick) {
    const sorted = (0, agents_1.sortedAgents)();
    if (sorted.length === 0) {
        (0, log_1.alert)('No agents');
        return;
    }
    chooser ??= hs.chooser.create();
    chooser.placeholder = 'Return focuses · ⌥Return sends the clipboard';
    chooser.onSelect = (choice) => {
        const id = choice?.['agentId'];
        if (typeof id === 'string') {
            onPick(id, hs.eventtap.currentModifiers().includes('alt'));
        }
    };
    chooser.setChoices(sorted.map((agent) => ({
        text: (0, agents_1.labelOf)(agent),
        subText: [agent.state, agent.wait?.summary, agent.cwd]
            .filter((part) => part !== undefined)
            .join(' · '),
        agentId: agent.id,
    })));
    chooser.show();
}
function closeChooser() {
    chooser?.hide();
    chooser = null;
}
