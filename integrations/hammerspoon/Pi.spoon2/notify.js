// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withdraw = withdraw;
exports.withdrawAll = withdrawAll;
exports.withdrawResolved = withdrawResolved;
exports.notifyEntered = notifyEntered;
const agents_1 = require("./agents");
const settings_1 = require("./settings");
const windows_1 = require("./windows");
const shown = new Map();
const BODIES = { waiting: 'Waiting for you', done: 'Turn finished' };
const SECOND_MS = 1000;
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
function notifyEntered(agent, previous, onClick) {
    if (!(0, settings_1.featureOn)('notify') ||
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
        callback: () => onClick(agent.id),
    });
    if (notification !== null) {
        notification.send();
        shown.set(agent.id, notification);
    }
}
