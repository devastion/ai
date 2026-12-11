// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.agents = exports.STATE_SYMBOLS = exports.STATE_ORDER = void 0;
exports.basename = basename;
exports.labelOf = labelOf;
exports.payloadProblem = payloadProblem;
exports.isPayload = isPayload;
exports.inState = inState;
exports.mostRecentlyHeard = mostRecentlyHeard;
exports.sortedAgents = sortedAgents;
exports.STATE_ORDER = [
    'waiting',
    'working',
    'done',
    'idle',
];
exports.STATE_SYMBOLS = {
    waiting: '!',
    working: '…',
    done: '✓',
    idle: '·',
};
const STATES = new Set(exports.STATE_ORDER).add('ended');
const REQUIRED_FIELDS = {
    id: 'string',
    cwd: 'string',
    pid: 'number',
    at: 'number',
};
const OPTIONAL_FIELDS = [
    'name',
    'last',
    'tmuxPane',
    'tmuxSocket',
    'tmuxBin',
    'bundleId',
];
const WAIT_KINDS = new Set([
    'select',
    'multiSelect',
    'confirm',
    'input',
    'editor',
    'wizard',
]);
exports.agents = new Map();
function basename(path) {
    return path.replace(/\/+$/, '').split('/').pop() ?? path;
}
function labelOf(agent) {
    return agent.name ?? basename(agent.cwd);
}
function payloadProblem(value) {
    if (typeof value !== 'object' || value === null) {
        return 'not an object';
    }
    const fields = new Map(Object.entries(value));
    for (const [key, type] of Object.entries(REQUIRED_FIELDS)) {
        if (typeof fields.get(key) !== type) {
            return `${key} is not a ${type}`;
        }
    }
    const state = fields.get('state');
    if (typeof state !== 'string' || !STATES.has(state)) {
        return 'state is unknown';
    }
    for (const key of OPTIONAL_FIELDS) {
        const field = fields.get(key);
        if (field !== undefined && typeof field !== 'string') {
            return `${key} is not a string`;
        }
    }
    const wait = fields.get('wait');
    if (wait !== undefined && !isWait(wait)) {
        return 'wait is not a wait';
    }
    return undefined;
}
function isWait(value) {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const fields = new Map(Object.entries(value));
    return (WAIT_KINDS.has(String(fields.get('kind'))) &&
        typeof fields.get('summary') === 'string');
}
function isPayload(value) {
    return payloadProblem(value) === undefined;
}
function inState(state) {
    return [...exports.agents.values()]
        .filter((agent) => agent.state === state)
        .toSorted((a, b) => a.since - b.since);
}
function mostRecentlyHeard() {
    return [...exports.agents.values()].toSorted((a, b) => b.heardAt - a.heardAt).at(0);
}
function sortedAgents() {
    return [...exports.agents.values()].toSorted((a, b) => exports.STATE_ORDER.indexOf(a.state) - exports.STATE_ORDER.indexOf(b.state) ||
        a.since - b.since);
}
