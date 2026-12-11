// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
const project_js_1 = require("./project.js");
const rpc_js_1 = require("./rpc.js");
const LOG = '[PiPilot]';
const MINUTE_MS = 60_000;
const SWEEP_SECONDS = 60;
const RENDER_SECONDS = 0.15;
const PANEL_WIDTH = 440;
const PANEL_HEIGHT = 300;
const PANEL_MARGIN = 16;
const PANEL_TOP = 40;
const TEXT_LENGTH = 110;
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
const DIALOG_METHODS = new Set(['select', 'confirm', 'input', 'editor']);
const DEFAULT_FEATURES = {
    context: true,
    ocr: false,
    panel: true,
    notify: true,
    menu: true,
};
const PANEL_COLUMNS = 56;
const processes = new Map();
let menu = null;
let sweeper = null;
let panel = null;
let panelProcess = null;
let panelPinned = false;
let hideTimer = null;
let renderTimer = null;
let dialogTail = Promise.resolve();
let openAsk = null;
const pilot = {
    features: { ...DEFAULT_FEATURES },
    command: 'pi',
    args: [],
    path: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
    sessionDir: null,
    projects: [],
    idleShutdownMinutes: 30,
    stopGraceSeconds: 5,
    panelLines: 10,
    panelSeconds: 8,
    maxContextChars: 8000,
    bindings: {
        prompt: promptAction,
        promptWithOcr: promptWithOcrAction,
        steer: steerAction,
        followUp: followUpAction,
        abort: abortAction,
        newSession: newSessionAction,
        togglePanel: togglePanelAction,
        switchProject: switchProjectAction,
    },
    processes: listProcesses,
    start,
    stop,
    shutdown,
};
const LOADER_PROPERTIES = [
    'name',
    'author',
    'version',
    'description',
    'bindHotkeys',
    'unbindHotkeys',
];
const KNOWN_SETTINGS = new Set([...Object.keys(pilot), ...LOADER_PROPERTIES]);
const KNOWN_FEATURES = new Set(Object.keys(DEFAULT_FEATURES));
let warned = false;
function log(message) {
    console.log(`${LOG} ${message}`);
}
function logError(error) {
    console.error(`${LOG} ${String(error)}`);
}
function alertUser(message) {
    hs.ui.alert(message).show();
}
function run(task) {
    task().catch((error) => {
        logError(error);
        alertUser(String(error));
    });
}
function basename(path) {
    return path.replace(/\/+$/, '').split('/').pop() ?? path;
}
function text(value) {
    return typeof value === 'string' ? value : '';
}
function truncate(value, length) {
    const single = value.replaceAll(/\s+/g, ' ').trim();
    return single.length > length ? `${single.slice(0, length)}…` : single;
}
function featureOn(name) {
    return pilot.features[name] ?? DEFAULT_FEATURES[name];
}
function wrapLine(line) {
    const rows = [];
    for (let start = 0; start < line.length; start += PANEL_COLUMNS) {
        rows.push(line.slice(start, start + PANEL_COLUMNS));
    }
    return rows.length === 0 ? [''] : rows;
}
function firstLine(value) {
    return (value
        .split('\n')
        .find((line) => line.trim() !== '')
        ?.trim() ?? '');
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
    const picked = await ask({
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
    return [...new Set([...pilot.projects, ...processes.keys()])];
}
function ensureProcess(root) {
    const existing = processes.get(root);
    if (existing !== undefined && !existing.stopping) {
        return existing;
    }
    ensureDirectory(sessionDirFor(root));
    const process = new rpc_js_1.RpcProcess({
        root,
        command: pilot.command,
        args: pilot.args,
        sessionDir: sessionDirFor(root),
        path: pilot.path,
        log,
        onChange: changed,
        onSettled: settled,
        onUiRequest: uiRequest,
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
    refresh();
}
function settled(process, aborted, hadRun) {
    if (!hadRun) {
        return;
    }
    if (featureOn('notify')) {
        const body = aborted
            ? 'Run aborted'
            : (process.errorText ?? firstLine(process.reply)) || 'Done';
        hs.notify.show(`Pi · ${basename(process.root)}`, body, () => {
            showPanel(process);
        });
    }
    if (panelProcess === process) {
        scheduleHide();
    }
}
function uiRequest(process, request) {
    if (request.method === 'notify') {
        if (featureOn('notify')) {
            hs.notify.show(`Pi · ${basename(process.root)}`, text(request.message));
        }
        return;
    }
    if (request.method === 'set_editor_text') {
        process.prefill = text(request.text);
        return;
    }
    if (DIALOG_METHODS.has(request.method)) {
        dialogTail = dialogTail
            .then(() => dialog(process, request))
            .catch(logError);
    }
}
async function dialog(process, request) {
    const timeoutMs = typeof request.timeout === 'number' ? request.timeout : undefined;
    if (request.method === 'confirm') {
        const answer = await ask({
            placeholder: `${text(request.title)} ${text(request.message)}`,
            choices: ['Yes', 'No'],
            timeoutMs,
        });
        process.answer(request.id, answer === null ? { cancelled: true } : { confirmed: answer === 'Yes' });
        return;
    }
    const options = Array.isArray(request.options)
        ? request.options.flatMap((option) => typeof option === 'string' ? [option] : [])
        : undefined;
    const value = await ask({
        placeholder: text(request.title),
        choices: request.method === 'select' ? options : undefined,
        prefill: request.method === 'editor' ? text(request.prefill) : undefined,
        timeoutMs,
    });
    process.answer(request.id, value === null ? { cancelled: true } : { value });
}
function ask(spec) {
    return new Promise((resolve) => {
        openAsk?.cancel();
        const chooser = hs.chooser.create();
        let timer = null;
        let finished = false;
        const finish = (value) => {
            if (finished) {
                return;
            }
            finished = true;
            timer?.stop();
            if (openAsk === current) {
                openAsk = null;
            }
            chooser.hide();
            resolve(value);
        };
        const current = { cancel: () => finish(null) };
        openAsk = current;
        chooser.placeholder = spec.placeholder;
        chooser.onSelect = (item) => {
            finish(item?.text ?? null);
        };
        chooser.onHide = () => {
            finish(null);
        };
        chooser.setChoices(spec.choices === undefined
            ? (query) => query === '' ? [] : [{ text: query, subText: 'Return sends' }]
            : spec.choices.map((choice) => ({ text: choice })));
        if (spec.prefill !== undefined) {
            chooser.query = spec.prefill;
            chooser.refreshChoices();
        }
        chooser.show();
        if (spec.timeoutMs !== undefined) {
            timer = hs.timer.doAfter(spec.timeoutMs / 1000, () => {
                finish(null);
            });
        }
    });
}
async function chooseRoot(path) {
    const root = path === null ? null : (0, project_js_1.rootOf)(path);
    if (root !== null) {
        return root;
    }
    return ask({ placeholder: 'Project for pi', choices: knownRoots() });
}
async function promptFlow(withOcr) {
    const path = (0, project_js_1.frontPath)();
    const context = featureOn('context')
        ? (0, project_js_1.formatContext)(await (0, project_js_1.captureContext)(withOcr || featureOn('ocr'), pilot.maxContextChars))
        : '';
    const root = await chooseRoot(path);
    if (root === null) {
        return;
    }
    const typed = await ask({
        placeholder: `Ask pi in ${basename(root)}`,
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
    showPanel(process);
}
function promptAction() {
    run(() => promptFlow(false));
}
function promptWithOcrAction() {
    run(() => promptFlow(true));
}
function steerAction() {
    run(async () => {
        const target = await busyTarget();
        if (target === undefined) {
            alertUser('No agent is running');
            return;
        }
        const typed = await ask({ placeholder: `Steer ${basename(target.root)}` });
        if (typed !== null) {
            await target.steer(typed);
        }
    });
}
function followUpAction() {
    run(async () => {
        const target = await busyTarget();
        if (target === undefined) {
            alertUser('No agent is running');
            return;
        }
        const typed = await ask({
            placeholder: `Queue for ${basename(target.root)} after this run`,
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
            alertUser('No agent is running');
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
    if (panelProcess !== null) {
        hidePanel();
        return;
    }
    const target = mostRecent();
    if (target !== undefined) {
        showPanel(target);
    }
}
function switchProjectAction() {
    run(async () => {
        const root = await chooseRoot(null);
        if (root !== null) {
            showPanel(ensureProcess(root));
        }
    });
}
function menuItems() {
    const live = [...processes.values()].toSorted((a, b) => a.root.localeCompare(b.root));
    const items = live.flatMap((process) => process.displayState === 'waiting-ui'
        ? [
            {
                title: `⚠ ${basename(process.root)} is waiting for your answer`,
                disabled: true,
            },
        ]
        : []);
    for (const process of live) {
        items.push({
            title: `${basename(process.root)}  ${process.displayState}`,
            tooltip: process.root,
            menu: [
                {
                    title: 'Abort',
                    fn: () => {
                        process.abort().catch(logError);
                    },
                },
                {
                    title: 'New session',
                    fn: () => {
                        process.newSession().catch(logError);
                    },
                },
                {
                    title: 'Show panel',
                    fn: () => {
                        showPanel(process);
                    },
                },
                {
                    title: 'Stop process',
                    fn: () => {
                        process.stop(pilot.stopGraceSeconds);
                    },
                },
            ],
        });
    }
    if (items.length > 0) {
        items.push({ title: '-' }, { title: 'Prompt…', fn: promptAction });
    }
    return items;
}
function refresh() {
    const live = [...processes.values()];
    if (menu !== null) {
        const top = PRIORITY.find((state) => live.some((process) => process.displayState === state));
        if (top === undefined) {
            menu.hide();
        }
        else {
            menu.title = `π${SYMBOLS[top]}`;
            menu.setTooltip(`Pi: ${live.length} project${live.length === 1 ? '' : 's'}`);
            menu.show();
        }
    }
    if (panelProcess !== null) {
        scheduleRender();
    }
}
function cancelHide() {
    hideTimer?.stop();
    hideTimer = null;
}
function scheduleHide() {
    if (panelPinned) {
        return;
    }
    cancelHide();
    hideTimer = hs.timer.doAfter(pilot.panelSeconds, hidePanel);
}
function hidePanel() {
    cancelHide();
    panelProcess = null;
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
    if (!featureOn('panel')) {
        return;
    }
    cancelHide();
    panelProcess = process;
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
    const header = `${basename(process.root)}  ·  ${process.displayState}${panelPinned ? '  (pinned)' : ''}`;
    const reply = process.reply
        .split('\n')
        .flatMap(wrapLine)
        .slice(-pilot.panelLines);
    const lines = [
        header,
        `› ${truncate(process.lastPrompt, TEXT_LENGTH)}`,
        ...process.tools
            .slice(-3)
            .map((tool) => `▸ ${truncate(tool, TEXT_LENGTH)}`),
        '',
        ...reply,
    ];
    if (process.errorText !== undefined) {
        lines.push(`error: ${truncate(process.errorText, TEXT_LENGTH)}`);
    }
    return lines.join('\n');
}
function render() {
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
function sweep() {
    for (const process of processes.values()) {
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
        console.warn(`${LOG} ignored unsupported settings: ${ignored.join(', ')}`);
    }
}
function destroyInterface() {
    menu?.destroy();
    menu = null;
    sweeper?.stop();
    sweeper = null;
    renderTimer?.stop();
    renderTimer = null;
    hidePanel();
    panel?.destroy();
    panel = null;
}
function start() {
    warnUnsupported();
    if (featureOn('menu') && menu === null) {
        menu = hs.menubar.create(true);
        menu.setMenu(menuItems);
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
    destroyInterface();
    return pilot;
}
function shutdown() {
    for (const process of processes.values()) {
        process.kill();
    }
    processes.clear();
    destroyInterface();
}
module.exports = pilot;
