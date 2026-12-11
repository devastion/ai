// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.queryAlive = queryAlive;
exports.isAlive = isAlive;
exports.forgetLiveness = forgetLiveness;
const QUERY_TIMEOUT_SECONDS = 1;
const PS = '/bin/sh';
let querying = false;
let results = new Map();
function parseAlive(text, pids) {
    const alive = new Set(text
        .split('\n')
        .map((line) => Number(line.trim()))
        .filter((pid) => Number.isInteger(pid)));
    return new Map(pids.map((pid) => [pid, alive.has(pid)]));
}
function queryAlive(pids, done) {
    if (querying || pids.length === 0) {
        return;
    }
    querying = true;
    const list = pids.map((pid) => String(Math.trunc(pid))).join(',');
    hs.task
        .runAsync(PS, ['-c', `ps -o pid= -p ${list} 2>/dev/null; exit 0`], {
        timeout: QUERY_TIMEOUT_SECONDS,
    })
        .then((result) => {
        results = parseAlive(result.stdout, pids);
        done();
    })
        .catch(() => undefined)
        .finally(() => {
        querying = false;
    });
}
function isAlive(pid) {
    return results.get(pid) ?? true;
}
function forgetLiveness() {
    results = new Map();
}
