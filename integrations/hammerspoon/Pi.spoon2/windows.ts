import { agents, basename } from './agents';
import type { Agent } from './agents';
import { alert, error } from './log';
import { settings } from './settings';
import { isTmuxAgent, paneInView, paneTitle, switchToPane } from './tmux';

let watcher: { filter: HSWindowFilter; key: string } | null = null;

function terminalBundles(agent?: Agent): Array<string> {
  const bundles = [
    ...(agent?.bundleId === undefined ? [] : [agent.bundleId]),
    ...settings().terminals,
  ];
  return [...new Set(bundles)];
}

function allTerminalBundles(): Set<string> {
  const bundles = new Set(settings().terminals);
  for (const agent of agents.values()) {
    if (agent.bundleId !== undefined) {
      bundles.add(agent.bundleId);
    }
  }
  return bundles;
}

function terminalWindows(agent: Agent): Array<HSWindow> {
  return terminalBundles(agent).flatMap((bundle) =>
    (hs.application.matchingBundleID(bundle)?.allWindows ?? []).filter(
      (window) => window.isStandard,
    ),
  );
}

function folderLabel(agent: Agent): string {
  const folder = basename(agent.cwd);
  const shared = [...agents.values()].some(
    (other) =>
      other.id !== agent.id &&
      other.cwd !== agent.cwd &&
      basename(other.cwd) === folder,
  );
  return shared
    ? agent.cwd.replace(/\/+$/, '').split('/').slice(-2).join('/')
    : folder;
}

function titleMatches(title: string | null, agent: Agent): boolean {
  return title?.endsWith(` - ${folderLabel(agent)}`) ?? false;
}

function focusedTerminal(agent: Agent): HSWindow | null {
  const focused = hs.window.focusedWindow();
  const bundle = focused?.application?.bundleID;
  if (
    focused === null ||
    bundle === null ||
    bundle === undefined ||
    !terminalBundles(agent).includes(bundle)
  ) {
    return null;
  }
  return focused;
}

export function isInView(agent: Agent): boolean {
  const focused = focusedTerminal(agent);
  if (focused === null) {
    return false;
  }
  if (isTmuxAgent(agent)) {
    return paneInView(agent, focused.title);
  }
  return (
    titleMatches(focused.title, agent) ||
    !terminalWindows(agent).some((window) => titleMatches(window.title, agent))
  );
}

export function isFocusedAgent(agent: Agent): boolean {
  const focused = focusedTerminal(agent);
  if (focused === null) {
    return false;
  }
  if (isTmuxAgent(agent)) {
    return paneInView(agent, focused.title);
  }
  return (
    titleMatches(focused.title, agent) || terminalWindows(agent).length === 1
  );
}

function launchTerminal(agent: Agent): void {
  const bundle = terminalBundles(agent).at(0);
  if (bundle === undefined) {
    return;
  }
  hs.application.launchOrFocus(bundle).catch((error_: unknown) => {
    error(`could not launch ${bundle}: ${String(error_)}`);
  });
}

function bringForward(agent: Agent, window: HSWindow | undefined): void {
  if (window !== undefined) {
    window.focus();
    return;
  }
  const first = terminalWindows(agent).at(0);
  if (first === undefined) {
    launchTerminal(agent);
  } else {
    first.application?.activate();
  }
}

export function focusAgent(agent: Agent): void {
  const windows = terminalWindows(agent);
  if (isTmuxAgent(agent)) {
    const title = paneTitle(agent);
    bringForward(
      agent,
      windows.find((window) => window.title === title),
    );
    void switchToPane(agent).then((switched) => {
      if (!switched) {
        error(`tmux could not switch to ${agent.tmuxPane}`);
      }
    });
    return;
  }
  const match =
    windows.find((window) => titleMatches(window.title, agent)) ??
    (windows.length === 1 ? windows[0] : undefined);
  bringForward(agent, match);
  if (match === undefined && windows.length > 1) {
    alert(`Could not tell which window is ${basename(agent.cwd)}'s`);
  }
}

export function syncFocusWatcher(onFocus: () => void): void {
  const bundles = allTerminalBundles();
  const key = [...bundles].toSorted().join(',');
  if (watcher?.key === key) {
    return;
  }
  stopFocusWatcher();
  const filter = hs.windowfilter.create([...bundles]);
  if (filter === null) {
    return;
  }
  filter.on('windowFocused', onFocus);
  watcher = { filter, key };
}

export function stopFocusWatcher(): void {
  watcher?.filter.pause();
  watcher = null;
}
