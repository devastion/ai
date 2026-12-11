import {
  captureContext,
  formatContext,
  frontPath,
  regionText,
  rootOf,
} from './project.js';
import { RpcProcess } from './rpc.js';
import type { DisplayState, UiRequest } from './rpc.js';
import { ask, askText, queueDialog } from './dialogs.js';
import { basename, firstLine, text } from './format.js';
import { alertUser, log, logError, LOG } from './log.js';
import { createMenu, destroyMenu, renderMenu } from './menu.js';
import {
  destroyPanel,
  panelSettled,
  refreshPanel,
  showPanel,
  togglePanel,
} from './panel.js';
import { sessionFiles, newestSession } from './sessions.js';
import { reportStateOf, reportToPi } from './report.js';
import { bindSettings, DEFAULT_FEATURES, featureOn } from './settings.js';
import type { PanelStyle, Project } from './settings.js';

const SWEEP_SECONDS = 60;
const MINUTE_MS = 60_000;

const processes = new Map<string, RpcProcess>();
const runTimers = new Map<RpcProcess, HSTimer>();
let sweeper: HSTimer | null = null;

const pilot = {
  features: { ...DEFAULT_FEATURES } as Partial<typeof DEFAULT_FEATURES>,
  command: 'pi',
  args: [] as Array<string>,
  path: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
  sessionDir: null as string | null,
  projects: [] as Array<Project>,
  panelStyle: 'auto' as PanelStyle,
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

bindSettings(pilot);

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

function run(task: () => Promise<void>): void {
  task().catch((error: unknown) => {
    logError(error);
    alertUser(String(error));
  });
}

function rootName(project: Project): string {
  return typeof project === 'string' ? project : project.root;
}

interface ProjectRun {
  command: string;
  args: Array<string>;
}

function projectOf(root: string): ProjectRun {
  const entry = pilot.projects.find((project) => rootName(project) === root);
  if (entry === undefined || typeof entry === 'string') {
    return { command: pilot.command, args: pilot.args };
  }
  return {
    command: entry.command ?? pilot.command,
    args: [...pilot.args, ...(entry.args ?? [])],
  };
}

function sessionDirFor(root: string): string {
  const base =
    pilot.sessionDir ??
    `${hs.fs.homeDirectory()}/.local/state/pi-pilot/sessions`;
  return `${base}/${root.replaceAll(/[^A-Za-z0-9._-]+/g, '-')}`;
}

function ensureDirectory(path: string): void {
  let current = '';
  for (const part of path.split('/').filter((piece) => piece !== '')) {
    current += `/${part}`;
    if (!hs.fs.exists(current)) {
      hs.fs.mkdir(current);
    }
  }
}

function showPanelOf(root: string): void {
  const process = processes.get(root);
  if (process !== undefined) {
    showPanel(process);
  }
}

function listProcesses(): Array<{ root: string; state: DisplayState }> {
  return [...processes.values()].map((process) => ({
    root: process.root,
    state: process.displayState,
  }));
}

async function busyTarget(): Promise<RpcProcess | undefined> {
  const busy = [...processes.values()].filter(
    (process) => process.busy && !process.stopping,
  );
  if (busy.length <= 1) {
    return busy.at(0);
  }
  const front = frontPath();
  const frontRoot = front === null ? null : rootOf(front);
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

function mostRecent(): RpcProcess | undefined {
  return [...processes.values()]
    .toSorted((a, b) => b.lastActivity - a.lastActivity)
    .at(0);
}

function knownRoots(): Array<string> {
  return [...new Set([...pilot.projects.map(rootName), ...processes.keys()])];
}

function ensureProcess(root: string): RpcProcess {
  const existing = processes.get(root);
  if (existing !== undefined && !existing.stopping) {
    return existing;
  }
  ensureDirectory(sessionDirFor(root));
  const project = projectOf(root);
  const process = new RpcProcess({
    root,
    command: project.command,
    args: project.args,
    sessionDir: sessionDirFor(root),
    path: pilot.path,
    log,
    onChange: changed,
    onSettled: settled,
    onUiRequest: uiRequest,
    latestSession: () =>
      pilot.resumeLastSession ? newestSession(sessionDirFor(root)) : undefined,
  });
  processes.set(root, process);
  process.start();
  refresh();
  return process;
}

function changed(process: RpcProcess): void {
  if (process.state === 'dead' && processes.get(process.root) === process) {
    processes.delete(process.root);
  }
  watchRun(process);
  reportToPi(process, reportStateOf(process));
  refresh();
}

function watchRun(process: RpcProcess): void {
  const timer = runTimers.get(process);
  if (!process.busy) {
    timer?.stop();
    runTimers.delete(process);
    return;
  }
  if (timer === undefined) {
    runTimers.set(
      process,
      hs.timer.doAfter(pilot.abortActionAfterSeconds, () => {
        runTimers.delete(process);
        if (process.busy) {
          stillRunning(process);
        }
      }),
    );
  }
}

function stillRunning(process: RpcProcess): void {
  if (!featureOn('notify')) {
    return;
  }
  hs.notify
    .create({
      title: `Pi · ${basename(process.root)}`,
      body: 'Still running',
      interruptionLevel: 'passive',
      actions: [{ identifier: 'abort', title: 'Abort' }],
      callback: (response) => {
        if (response.actionIdentifier === 'abort') {
          process.abort().catch(logError);
        }
      },
    })
    ?.send();
}

function sendFollowUp(process: RpcProcess, message: string): void {
  if (message.trim() === '') {
    return;
  }
  const sent = process.busy
    ? process.followUp(message)
    : process.prompt(message);
  sent.catch(logError);
}

function notifyRun(process: RpcProcess, body: string): void {
  hs.notify
    .create({
      title: `Pi · ${basename(process.root)}`,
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
        } else {
          showPanel(process);
        }
      },
    })
    ?.send();
}

function settled(process: RpcProcess, aborted: boolean, hadRun: boolean): void {
  if (!hadRun) {
    return;
  }
  if (!aborted) {
    reportToPi(process, 'done');
  }
  if (featureOn('notify')) {
    const body = aborted
      ? 'Run aborted'
      : (process.errorText ?? firstLine(process.reply)) || 'Done';
    notifyRun(process, body);
  }
  panelSettled(process);
}

function uiRequest(process: RpcProcess, request: UiRequest): void {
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
  queueDialog(process, request);
}

async function chooseRoot(path: string | null): Promise<string | null> {
  const root = path === null ? null : rootOf(path);
  if (root !== null) {
    return root;
  }
  return ask({ placeholder: 'Project for pi', choices: knownRoots() });
}

function regionContext(value: string | undefined): string {
  return value === undefined
    ? ''
    : `[Context from a captured region]\nText on screen (OCR):\n${value}`;
}

async function promptFlow(withOcr: boolean, region: boolean): Promise<void> {
  const path = frontPath();
  const captured = featureOn('context')
    ? formatContext(
        await captureContext(
          withOcr || featureOn('ocr'),
          pilot.maxContextChars,
        ),
      )
    : '';
  const regionBlock = region
    ? regionContext(await regionText(pilot.maxContextChars))
    : '';
  const context = [captured, regionBlock]
    .filter((part) => part !== '')
    .join('\n\n');
  const root = await chooseRoot(path);
  if (root === null) {
    return;
  }
  const typed = await askText({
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
  } else {
    await process.prompt(message);
  }
  showPanel(process);
}

function promptAction(): void {
  run(() => promptFlow(false, false));
}

function promptWithOcrAction(): void {
  run(() => promptFlow(true, false));
}

function promptWithRegionAction(): void {
  run(() => promptFlow(false, true));
}

function sessionsAction(process: RpcProcess): void {
  run(async () => {
    const files = sessionFiles(sessionDirFor(process.root));
    if (files.length === 0) {
      alertUser('No sessions yet');
      return;
    }
    const picked = await ask({
      placeholder: `Session for ${basename(process.root)}`,
      choices: files.map((file) => file.name),
    });
    const file = files.find((candidate) => candidate.name === picked);
    if (file !== undefined) {
      await process.switchSession(file.path);
    }
  });
}

function steerAction(): void {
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

function followUpAction(): void {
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

function abortAction(): void {
  run(async () => {
    const target = await busyTarget();
    if (target === undefined) {
      alertUser('No agent is running');
      return;
    }
    await target.abort();
  });
}

function newSessionAction(): void {
  run(async () => {
    await mostRecent()?.newSession();
  });
}

function togglePanelAction(): void {
  togglePanel(mostRecent());
}

function switchProjectAction(): void {
  run(async () => {
    const root = await chooseRoot(null);
    if (root !== null) {
      showPanel(ensureProcess(root));
    }
  });
}

function refresh(): void {
  renderMenu([...processes.values()]);
  refreshPanel();
}

function sweep(): void {
  for (const process of processes.values()) {
    if (process.busy || process.displayState === 'waiting-ui') {
      reportToPi(process, reportStateOf(process));
    }
    if (process.idleFor(pilot.idleShutdownMinutes * MINUTE_MS)) {
      process.stop(pilot.stopGraceSeconds);
    }
  }
}

function warnUnsupported(): void {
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

function stopRunTimers(): void {
  for (const timer of runTimers.values()) {
    timer.stop();
  }
  runTimers.clear();
}

function destroyInterface(): void {
  destroyMenu();
  sweeper?.stop();
  sweeper = null;
  destroyPanel();
}

function start(): typeof pilot {
  warnUnsupported();
  if (featureOn('menu')) {
    createMenu({
      processes: () => [...processes.values()],
      prompt: promptAction,
      showPanel,
      sessions: sessionsAction,
    });
  }
  if (sweeper === null) {
    sweeper = hs.timer.doEvery(SWEEP_SECONDS, sweep);
  }
  refresh();
  return pilot;
}

function stop(): typeof pilot {
  for (const process of processes.values()) {
    process.stop(pilot.stopGraceSeconds);
  }
  stopRunTimers();
  destroyInterface();
  return pilot;
}

function shutdown(): void {
  for (const process of processes.values()) {
    process.kill();
  }
  processes.clear();
  stopRunTimers();
  destroyInterface();
}

export = pilot;
