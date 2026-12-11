import {
  agents,
  basename,
  sortedAgents,
  STATE_ORDER,
  STATE_SYMBOLS,
} from './agents';
import type { AgentState } from './agents';
import { awakeSummary, currentAwakeMode, setAwakeMode } from './awake';
import type { AwakeMode } from './awake';
import { MINUTE_MS, featureOn } from './settings';

interface MenuActions {
  focus: (id: string) => void;
  reload: () => void;
  isBusy: () => boolean;
}

const STATE_ICONS: Record<AgentState, string> = {
  waiting: 'exclamationmark.circle.fill',
  working: 'circle.lefthalf.filled',
  done: 'checkmark.circle.fill',
  idle: 'circle',
};
const AWAKE_MODES: ReadonlyArray<AwakeMode> = ['auto', 'on', 'off'];

let item: HSMenuBarItem | null = null;
let actions: MenuActions | null = null;

function ageText(sinceMs: number): string {
  const minutes = Math.floor((Date.now() - sinceMs) / MINUTE_MS);
  return minutes < 1 ? '<1m' : `${minutes}m`;
}

function menuItems(): Array<HSMenuItem> {
  const current = actions;
  if (current === null) {
    return [];
  }
  const rows: Array<HSMenuItem> = sortedAgents().map((agent) => ({
    title: `${STATE_SYMBOLS[agent.state]}  ${basename(agent.cwd)}  ${agent.state} ${ageText(agent.since)}`,
    tooltip: agent.cwd,
    fn: () => {
      current.focus(agent.id);
    },
  }));
  if (rows.length > 0) {
    rows.push({ title: '-' });
  }
  if (featureOn('awake')) {
    rows.push({
      title: `Keep awake  ${awakeSummary()}`,
      menu: AWAKE_MODES.map((mode) => ({
        title: mode[0]?.toUpperCase() + mode.slice(1),
        checked: currentAwakeMode() === mode,
        fn: () => {
          setAwakeMode(mode, current.isBusy());
        },
      })),
    });
  }
  rows.push(
    {
      title: 'Open Console',
      fn: () => {
        hs.openConsole();
      },
    },
    { title: 'Reload', fn: current.reload },
  );
  return rows;
}

export function createMenu(menuActions: MenuActions): void {
  actions = menuActions;
  if (item === null) {
    item = hs.menubar.create(true);
    item.setMenu(menuItems);
  }
}

export function destroyMenu(): void {
  item?.destroy();
  item = null;
}

export function renderMenu(): void {
  if (item === null) {
    return;
  }
  const states = new Set([...agents.values()].map((agent) => agent.state));
  const top = STATE_ORDER.find((state) => states.has(state));
  if (top === undefined) {
    item.hide();
    return;
  }
  const waiting = [...agents.values()].filter(
    (agent) => agent.state === 'waiting',
  ).length;
  const icon = HSImage.fromSymbol(STATE_ICONS[top]);
  item.setIcon(icon);
  item.title =
    icon === null
      ? `π${STATE_SYMBOLS[top]}`
      : top === 'waiting'
        ? String(waiting)
        : '';
  item.setTooltip(
    `${agents.size} agent${agents.size === 1 ? '' : 's'}, most urgent: ${top}`,
  );
  item.show();
}
