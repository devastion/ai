// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTmuxAgent = isTmuxAgent;
exports.paneTitle = paneTitle;
exports.paneInView = paneInView;
exports.queryServers = queryServers;
exports.forgetServers = forgetServers;
exports.switchToPane = switchToPane;
exports.sendKeys = sendKeys;
exports.pasteIntoPane = pasteIntoPane;
const FORMAT = [
    '#{pane_id}',
    '#{pane_active}',
    '#{window_active}',
    '#{session_attached}',
    '#{pane_title}',
].join('\t');
const FIELD_COUNT = 5;
const QUERY_TIMEOUT_SECONDS = 1;
const rowsBySocket = new Map();
const querying = new Set();
function isTmuxAgent(agent) {
    return (agent.tmuxPane !== undefined &&
        agent.tmuxSocket !== undefined &&
        agent.tmuxBin !== undefined);
}
function parsePanes(text) {
    const rows = [];
    for (const line of text.split('\n')) {
        const parts = line.split('\t');
        if (parts.length < FIELD_COUNT || !/^%\d+$/.test(parts[0] ?? '')) {
            continue;
        }
        const [pane = '', active, windowActive, attached] = parts;
        rows.push({
            pane,
            shown: active === '1' && windowActive === '1' && Number(attached ?? 0) > 0,
            title: parts.slice(FIELD_COUNT - 1).join('\t'),
        });
    }
    return rows;
}
function paneTitle(agent) {
    return rowsBySocket
        .get(agent.tmuxSocket)
        ?.find((row) => row.pane === agent.tmuxPane)?.title;
}
function paneInView(agent, focusedTitle) {
    const row = rowsBySocket
        .get(agent.tmuxSocket)
        ?.find((candidate) => candidate.pane === agent.tmuxPane);
    return (row !== undefined &&
        row.shown &&
        focusedTitle !== null &&
        row.title === focusedTitle);
}
function queryServers(watched, done) {
    const servers = new Map();
    for (const agent of watched) {
        if (isTmuxAgent(agent)) {
            servers.set(agent.tmuxSocket, agent);
        }
    }
    for (const socket of rowsBySocket.keys()) {
        if (!servers.has(socket)) {
            rowsBySocket.delete(socket);
        }
    }
    for (const [socket, agent] of servers) {
        if (querying.has(socket)) {
            continue;
        }
        querying.add(socket);
        hs.task
            .runAsync(agent.tmuxBin, ['-S', socket, 'list-panes', '-a', '-F', FORMAT], { timeout: QUERY_TIMEOUT_SECONDS })
            .then((result) => {
            rowsBySocket.set(socket, parsePanes(result.stdout));
            done();
        })
            .catch(() => undefined)
            .finally(() => querying.delete(socket));
    }
}
function forgetServers() {
    rowsBySocket.clear();
}
function switchToPane(agent) {
    const { tmuxPane: pane, tmuxSocket: socket } = agent;
    return hs.task
        .runAsync(agent.tmuxBin, [
        '-S',
        socket,
        'switch-client',
        '-t',
        pane,
        ';',
        'select-window',
        '-t',
        pane,
        ';',
        'select-pane',
        '-t',
        pane,
    ])
        .then(() => true)
        .catch(() => false);
}
function sendKeys(agent, keys) {
    return hs.task
        .runAsync(agent.tmuxBin, [
        '-S',
        agent.tmuxSocket,
        'send-keys',
        '-t',
        agent.tmuxPane,
        ...keys,
    ])
        .then(() => true)
        .catch(() => false);
}
function pasteIntoPane(agent, file) {
    const buffer = `pi-${agent.pid}`;
    return hs.task
        .runAsync(agent.tmuxBin, [
        '-S',
        agent.tmuxSocket,
        'load-buffer',
        '-b',
        buffer,
        file,
        ';',
        'paste-buffer',
        '-p',
        '-d',
        '-b',
        buffer,
        '-t',
        agent.tmuxPane,
    ])
        .then(() => true)
        .catch(() => false);
}
