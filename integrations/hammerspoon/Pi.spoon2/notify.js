// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withdraw = withdraw;
exports.withdrawAll = withdrawAll;
exports.withdrawResolved = withdrawResolved;
exports.notifyEntered = notifyEntered;
const agents_1 = require("./agents");
const power_1 = require("./power");
const settings_1 = require("./settings");
const windows_1 = require("./windows");
const shown = new Map();
const BODIES = { waiting: 'Waiting for you', done: 'Turn finished' };
const SECOND_MS = 1000;
function actionsOf(agent) {
    const mode = (0, settings_1.settings)().notifyActions;
    if (mode === 'none') {
        return [];
    }
    if (agent.state === 'done' || agent.wait?.kind === 'input') {
        return [
            {
                identifier: 'reply',
                title: 'Reply',
                textInput: true,
                textInputPlaceholder: 'Reply to the agent',
            },
        ];
    }
    if (mode === 'all' && agent.wait?.kind === 'confirm') {
        return [
            { identifier: 'approve', title: 'Approve' },
            { identifier: 'deny', title: 'Deny', destructive: true },
        ];
    }
    return [];
}
function bodyOf(agent) {
    if (agent.state === 'waiting') {
        return agent.wait?.summary ?? BODIES.waiting;
    }
    return agent.last ?? BODIES.done;
}
function withdraw(id) {
    shown.get(id)?.withdraw();
    shown.delete(id);
}
function withdrawAll() {
    for (const id of shown.keys()) {
        withdraw(id);
    }
}
function withdrawResolved(agents) {
    for (const id of shown.keys()) {
        const agent = agents.get(id);
        if (agent === undefined ||
            (agent.state !== 'waiting' && agent.state !== 'done') ||
            (0, windows_1.isInView)(agent)) {
            withdraw(id);
        }
    }
}
function notifyEntered(agent, previous, handlers) {
    if (!(0, settings_1.featureOn)('notify') ||
        agent.source === 'pilot' ||
        (agent.state !== 'waiting' && agent.state !== 'done') ||
        (0, windows_1.isInView)(agent)) {
        return;
    }
    const turnMs = agent.at - (previous?.since ?? agent.at);
    if (agent.state === 'done' &&
        turnMs < (0, settings_1.settings)().notifyMinSeconds * SECOND_MS) {
        return;
    }
    withdraw(agent.id);
    const notification = hs.notify.create({
        title: (0, agents_1.labelOf)(agent),
        body: bodyOf(agent),
        threadIdentifier: `agent-${agent.id}`,
        actions: actionsOf(agent),
        interruptionLevel: (0, power_1.isLocked)() ? 'timeSensitive' : 'active',
        callback: (response) => {
            switch (response.actionIdentifier) {
                case 'reply':
                    handlers.reply(agent, response.userText ?? '');
                    break;
                case 'approve':
                    handlers.answer(agent, 'Enter');
                    break;
                case 'deny':
                    handlers.answer(agent, 'Escape');
                    break;
                default:
                    handlers.focus(agent.id);
            }
        },
    });
    if (notification !== null) {
        notification.send();
        shown.set(agent.id, notification);
    }
    if (agent.state === 'waiting' &&
        (0, settings_1.settings)().announceWhenLocked &&
        (0, power_1.isLocked)()) {
        void hs.speech.announce(`${(0, agents_1.labelOf)(agent)} is waiting`);
    }
}
