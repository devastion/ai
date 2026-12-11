import { basename } from './format.js';
import { logError } from './log.js';
import { settings } from './settings.js';
import type { DisplayState, RpcProcess } from './rpc.js';

export interface MenuActions {
  processes: () => Array<RpcProcess>;
  prompt: () => void;
  showPanel: (process: RpcProcess) => void;
  sessions: (process: RpcProcess) => void;
}

const PRIORITY: ReadonlyArray<DisplayState> = [
  'waiting-ui',
  'retrying',
  'compacting',
  'running',
  'starting',
  'idle',
];
const SYMBOLS: Record<DisplayState, string> = {
  'waiting-ui': '!',
  retrying: '↻',
  compacting: '⇣',
  running: '…',
  starting: '…',
  idle: '·',
  dead: '',
};

let menu: HSMenuBarItem | null = null;
let actions: MenuActions | null = null;

function menuItems(): Array<HSMenuItem> {
  const current = actions;
  if (current === null) {
    return [];
  }
  const live = current
    .processes()
    .toSorted((a, b) => a.root.localeCompare(b.root));
  const items: Array<HSMenuItem> = live.flatMap((process) =>
    process.displayState === 'waiting-ui'
      ? [
          {
            title: `⚠ ${basename(process.root)} is waiting for your answer`,
            disabled: true,
          },
        ]
      : [],
  );
  for (const process of live) {
    items.push({
      title: `${basename(process.root)}  ${process.displayState}${process.statusText() === '' ? '' : ` · ${process.statusText()}`}`,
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
            current.showPanel(process);
          },
        },
        {
          title: 'Sessions…',
          fn: () => {
            current.sessions(process);
          },
        },
        {
          title: 'Stop process',
          fn: () => {
            process.stop(settings().stopGraceSeconds);
          },
        },
      ],
    });
  }
  if (items.length > 0) {
    items.push({ title: '-' }, { title: 'Prompt…', fn: current.prompt });
  }
  return items;
}

export function createMenu(menuActions: MenuActions): void {
  if (menu !== null) {
    return;
  }
  actions = menuActions;
  menu = hs.menubar.create(true);
  menu.setMenu(menuItems);
}

export function renderMenu(live: Array<RpcProcess>): void {
  if (menu === null) {
    return;
  }
  const top = PRIORITY.find((state) =>
    live.some((process) => process.displayState === state),
  );
  if (top === undefined) {
    menu.hide();
    return;
  }
  menu.title = `π${SYMBOLS[top]}`;
  menu.setTooltip(`Pi: ${live.length} project${live.length === 1 ? '' : 's'}`);
  menu.show();
}

export function destroyMenu(): void {
  menu?.destroy();
  menu = null;
  actions = null;
}
