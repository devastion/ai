// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
const project_js_1 = require("./project.js");
const rpc_js_1 = require("./rpc.js");
const dialogs_js_1 = require("./dialogs.js");
const format_js_1 = require("./format.js");
const log_js_1 = require("./log.js");
const menu_js_1 = require("./menu.js");
const panel_js_1 = require("./panel.js");
const sessions_js_1 = require("./sessions.js");
const report_js_1 = require("./report.js");
const settings_js_1 = require("./settings.js");
const SWEEP_SECONDS = 60;
const MINUTE_MS = 60_000;
const processes = new Map();
const runTimers = new Map();
let sweeper = null;
const pilot = {
    features: { ...settings_js_1.DEFAULT_FEATURES },
    command: 'pi',
    args: [],
    path: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
    sessionDir: null,
    projects: [],
    panelStyle: 'auto',
    resumeLastSession: true,
    abortActionAfterSeconds: 60,
    reportToPi: true,
    idleShutdownMinutes: 30,
    stopGraceSeconds: 5,
    panelLines: 10,
    panelSeconds: 8,
    maxContextChars: 8000,
    bindings: {
        prompt: promptAction,
        promptWithOcr: promptWithOcrAction,
        promptWithRegion: promptWithRegionAction,
        steer: steerAction,
        followUp: followUpAction,
        abort: abortAction,
        newSession: newSessionAction,
        togglePanel: togglePanelAction,
        switchProject: switchProjectAction,
    },
    processes: listProcesses,
    showPanel: showPanelOf,
    start,
    stop,
    shutdown,
};
(0, settings_js_1.bindSettings)(pilot);
const LOADER_PROPERTIES = [
    'name',
    'author',
    'version',
    'description',
    'bindHotkeys',
    'unbindHotkeys',
];
const KNOWN_SETTINGS = new Set([...Object.keys(pilot), ...LOADER_PROPERTIES]);
const KNOWN_FEATURES = new Set(Object.keys(settings_js_1.DEFAULT_FEATURES));
let warned = false;
function run(task) {
    task().catch((error) => {
        (0, log_js_1.logError)(error);
        (0, log_js_1.alertUser)(String(error));
    });
}
function rootName(project) {
    return typeof project === 'string' ? project : project.root;
}
function projectOf(root) {
    const entry = pilot.projects.find((project) => rootName(project) === root);
    if (entry === undefined || typeof entry === 'string') {
        return { command: pilot.command, args: pilot.args };
    }
    return {
        command: entry.command ?? pilot.command,
        args: [...pilot.args, ...(entry.args ?? [])],
    };
}
function sessionDirFor(root) {
    const base = pilot.sessionDir ??
        `${hs.fs.homeDirectory()}/.local/state/pi-pilot/sessions`;
    return `${base}/${root.replaceAll(/[^A-Za-z0-9._-]+/g, '-')}`;
}
function ensureDirectory(path) {
    let current = '';
    for (const part of path.split('/').filter((piece) => piece !== '')) {
        current += `/${part}`;
        if (!hs.fs.exists(current)) {
            hs.fs.mkdir(current);
        }
    }
}
function showPanelOf(root) {
    const process = processes.get(root);
    if (process !== undefined) {
        (0, panel_js_1.showPanel)(process);
    }
}
function listProcesses() {
    return [...processes.values()].map((process) => ({
        root: process.root,
        state: process.displayState,
    }));
}
async function busyTarget() {
    const busy = [...processes.values()].filter((process) => process.busy && !process.stopping);
    if (busy.length <= 1) {
        return busy.at(0);
    }
    const front = (0, project_js_1.frontPath)();
    const frontRoot = front === null ? null : (0, project_js_1.rootOf)(front);
    const inFront = busy.find((process) => process.root === frontRoot);
    if (inFront !== undefined) {
        return inFront;
    }
    const picked = await (0, dialogs_js_1.ask)({
        placeholder: 'Which project?',
        choices: busy.map((process) => process.root),
    });
    return busy.find((process) => process.root === picked);
}
function mostRecent() {
    return [...processes.values()]
        .toSorted((a, b) => b.lastActivity - a.lastActivity)
        .at(0);
}
function knownRoots() {
    return [...new Set([...pilot.projects.map(rootName), ...processes.keys()])];
}
function ensureProcess(root) {
    const existing = processes.get(root);
    if (existing !== undefined && !existing.stopping) {
        return existing;
    }
    ensureDirectory(sessionDirFor(root));
    const project = projectOf(root);
    const process = new rpc_js_1.RpcProcess({
        root,
        command: project.command,
        args: project.args,
        sessionDir: sessionDirFor(root),
        path: pilot.path,
        log: log_js_1.log,
        onChange: changed,
        onSettled: settled,
        onUiRequest: uiRequest,
        latestSession: () => pilot.resumeLastSession ? (0, sessions_js_1.newestSession)(sessionDirFor(root)) : undefined,
    });
    processes.set(root, process);
    process.start();
    refresh();
    return process;
}
function changed(process) {
    if (process.state === 'dead' && processes.get(process.root) === process) {
        processes.delete(process.root);
    }
    watchRun(process);
    (0, report_js_1.reportToPi)(process, (0, report_js_1.reportStateOf)(process));
    refresh();
}
function watchRun(process) {
    const timer = runTimers.get(process);
    if (!process.busy) {
        timer?.stop();
        runTimers.delete(process);
        return;
    }
    if (timer === undefined) {
        runTimers.set(process, hs.timer.doAfter(pilot.abortActionAfterSeconds, () => {
            runTimers.delete(process);
            if (process.busy) {
                stillRunning(process);
            }
        }));
    }
}
function stillRunning(process) {
    if (!(0, settings_js_1.featureOn)('notify')) {
        return;
    }
    hs.notify
        .create({
        title: `Pi · ${(0, format_js_1.basename)(process.root)}`,
        body: 'Still running',
        interruptionLevel: 'passive',
        actions: [{ identifier: 'abort', title: 'Abort' }],
        callback: (response) => {
            if (response.actionIdentifier === 'abort') {
                process.abort().catch(log_js_1.logError);
            }
        },
    })
        ?.send();
}
function sendFollowUp(process, message) {
    if (message.trim() === '') {
        return;
    }
    const sent = process.busy
        ? process.followUp(message)
        : process.prompt(message);
    sent.catch(log_js_1.logError);
}
function notifyRun(process, body) {
    hs.notify
        .create({
        title: `Pi · ${(0, format_js_1.basename)(process.root)}`,
        body,
        actions: [
            {
                identifier: 'followup',
                title: 'Follow up',
                textInput: true,
                textInputPlaceholder: 'Message for pi',
            },
            { identifier: 'panel', title: 'Show panel' },
        ],
        callback: (response) => {
            if (response.actionIdentifier === 'followup') {
                sendFollowUp(process, response.userText ?? '');
            }
            else {
                (0, panel_js_1.showPanel)(process);
            }
        },
    })
        ?.send();
}
function settled(process, aborted, hadRun) {
    if (!hadRun) {
        return;
    }
    if (!aborted) {
        (0, report_js_1.reportToPi)(process, 'done');
    }
    if ((0, settings_js_1.featureOn)('notify')) {
        const body = aborted
            ? 'Run aborted'
            : (process.errorText ?? (0, format_js_1.firstLine)(process.reply)) || 'Done';
        notifyRun(process, body);
    }
    (0, panel_js_1.panelSettled)(process);
}
function uiRequest(process, request) {
    if (request.method === 'notify') {
        if ((0, settings_js_1.featureOn)('notify')) {
            hs.notify.show(`Pi · ${(0, format_js_1.basename)(process.root)}`, (0, format_js_1.text)(request.message));
        }
        return;
    }
    if (request.method === 'set_editor_text') {
        process.prefill = (0, format_js_1.text)(request.text);
        return;
    }
    (0, dialogs_js_1.queueDialog)(process, request);
}
async function chooseRoot(path) {
    const root = path === null ? null : (0, project_js_1.rootOf)(path);
    if (root !== null) {
        return root;
    }
    return (0, dialogs_js_1.ask)({ placeholder: 'Project for pi', choices: knownRoots() });
}
function regionContext(value) {
    return value === undefined
        ? ''
        : `[Context from a captured region]\nText on screen (OCR):\n${value}`;
}
async function promptFlow(withOcr, region) {
    const path = (0, project_js_1.frontPath)();
    const captured = (0, settings_js_1.featureOn)('context')
        ? (0, project_js_1.formatContext)(await (0, project_js_1.captureContext)(withOcr || (0, settings_js_1.featureOn)('ocr'), pilot.maxContextChars))
        : '';
    const regionBlock = region
        ? regionContext(await (0, project_js_1.regionText)(pilot.maxContextChars))
        : '';
    const context = [captured, regionBlock]
        .filter((part) => part !== '')
        .join('\n\n');
    const root = await chooseRoot(path);
    if (root === null) {
        return;
    }
    const typed = await (0, dialogs_js_1.askText)({
        placeholder: `Ask pi in ${(0, format_js_1.basename)(root)}`,
        prefill: processes.get(root)?.takePrefill(),
    });
    if (typed === null) {
        return;
    }
    const process = ensureProcess(root);
    const message = context === '' ? typed : `${context}\n\n${typed}`;
    if (process.busy) {
        await process.followUp(message);
    }
    else {
        await process.prompt(message);
    }
    (0, panel_js_1.showPanel)(process);
}
function promptAction() {
    run(() => promptFlow(false, false));
}
function promptWithOcrAction() {
    run(() => promptFlow(true, false));
}
function promptWithRegionAction() {
    run(() => promptFlow(false, true));
}
function sessionsAction(process) {
    run(async () => {
        const files = (0, sessions_js_1.sessionFiles)(sessionDirFor(process.root));
        if (files.length === 0) {
            (0, log_js_1.alertUser)('No sessions yet');
            return;
        }
        const picked = await (0, dialogs_js_1.ask)({
            placeholder: `Session for ${(0, format_js_1.basename)(process.root)}`,
            choices: files.map((file) => file.name),
        });
        const file = files.find((candidate) => candidate.name === picked);
        if (file !== undefined) {
            await process.switchSession(file.path);
        }
    });
}
function steerAction() {
    run(async () => {
        const target = await busyTarget();
        if (target === undefined) {
            (0, log_js_1.alertUser)('No agent is running');
            return;
        }
        const typed = await (0, dialogs_js_1.ask)({ placeholder: `Steer ${(0, format_js_1.basename)(target.root)}` });
        if (typed !== null) {
            await target.steer(typed);
        }
    });
}
function followUpAction() {
    run(async () => {
        const target = await busyTarget();
        if (target === undefined) {
            (0, log_js_1.alertUser)('No agent is running');
            return;
        }
        const typed = await (0, dialogs_js_1.ask)({
            placeholder: `Queue for ${(0, format_js_1.basename)(target.root)} after this run`,
        });
        if (typed !== null) {
            await target.followUp(typed);
        }
    });
}
function abortAction() {
    run(async () => {
        const target = await busyTarget();
        if (target === undefined) {
            (0, log_js_1.alertUser)('No agent is running');
            return;
        }
        await target.abort();
    });
}
function newSessionAction() {
    run(async () => {
        await mostRecent()?.newSession();
    });
}
function togglePanelAction() {
    (0, panel_js_1.togglePanel)(mostRecent());
}
function switchProjectAction() {
    run(async () => {
        const root = await chooseRoot(null);
        if (root !== null) {
            (0, panel_js_1.showPanel)(ensureProcess(root));
        }
    });
}
function refresh() {
    (0, menu_js_1.renderMenu)([...processes.values()]);
    (0, panel_js_1.refreshPanel)();
}
function sweep() {
    for (const process of processes.values()) {
        if (process.busy || process.displayState === 'waiting-ui') {
            (0, report_js_1.reportToPi)(process, (0, report_js_1.reportStateOf)(process));
        }
        if (process.idleFor(pilot.idleShutdownMinutes * MINUTE_MS)) {
            process.stop(pilot.stopGraceSeconds);
        }
    }
}
function warnUnsupported() {
    if (warned) {
        return;
    }
    warned = true;
    const settings = Object.keys(pilot).filter((key) => !KNOWN_SETTINGS.has(key));
    const features = Object.entries(pilot.features)
        .filter(([key, on]) => !KNOWN_FEATURES.has(key) && Boolean(on))
        .map(([key]) => `features.${key}`);
    const ignored = [...settings, ...features];
    if (ignored.length > 0) {
        console.warn(`${log_js_1.LOG} ignored unsupported settings: ${ignored.join(', ')}`);
    }
}
function stopRunTimers() {
    for (const timer of runTimers.values()) {
        timer.stop();
    }
    runTimers.clear();
}
function destroyInterface() {
    (0, menu_js_1.destroyMenu)();
    sweeper?.stop();
    sweeper = null;
    (0, panel_js_1.destroyPanel)();
}
function start() {
    warnUnsupported();
    if ((0, settings_js_1.featureOn)('menu')) {
        (0, menu_js_1.createMenu)({
            processes: () => [...processes.values()],
            prompt: promptAction,
            showPanel: panel_js_1.showPanel,
            sessions: sessionsAction,
        });
    }
    if (sweeper === null) {
        sweeper = hs.timer.doEvery(SWEEP_SECONDS, sweep);
    }
    refresh();
    return pilot;
}
function stop() {
    for (const process of processes.values()) {
        process.stop(pilot.stopGraceSeconds);
    }
    stopRunTimers();
    destroyInterface();
    return pilot;
}
function shutdown() {
    for (const process of processes.values()) {
        process.kill();
    }
    processes.clear();
    stopRunTimers();
    destroyInterface();
}
module.exports = pilot;
