import { basename, truncate, wrapLine } from './format.js';
import { featureOn, settings } from './settings.js';
import type { RpcProcess } from './rpc.js';
import {
  destroyWebPanel,
  hideWebPanel,
  renderWebPanel,
  showWebPanel,
  webPanelEnabled,
} from './webpanel.js';

const RENDER_SECONDS = 0.15;
const PANEL_WIDTH = 440;
const PANEL_HEIGHT = 300;
const PANEL_MARGIN = 16;
const PANEL_TOP = 40;
const PANEL_COLUMNS = 56;
const TEXT_LENGTH = 110;

let panel: HSCanvas | null = null;
let panelProcess: RpcProcess | null = null;
let panelPinned = false;
let hideTimer: HSTimer | null = null;
let renderTimer: HSTimer | null = null;

function cancelHide(): void {
  hideTimer?.stop();
  hideTimer = null;
}

function scheduleHide(): void {
  if (panelPinned) {
    return;
  }
  cancelHide();
  hideTimer = hs.timer.doAfter(settings().panelSeconds, hidePanel);
}

export function hidePanel(): void {
  cancelHide();
  panelProcess = null;
  hideWebPanel();
  panel?.hide();
}

function togglePin(): void {
  panelPinned = !panelPinned;
  if (panelPinned) {
    cancelHide();
  } else if (panelProcess !== null && !panelProcess.busy) {
    scheduleHide();
  }
  scheduleRender();
}

export function showPanel(process: RpcProcess): void {
  if (!featureOn('panel')) {
    return;
  }
  cancelHide();
  panelProcess = process;
  if (webPanelEnabled()) {
    showWebPanel(process, panelPinned, { pin: togglePin, hide: hidePanel });
    return;
  }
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

export function togglePanel(target: RpcProcess | undefined): void {
  if (panelProcess !== null) {
    hidePanel();
    return;
  }
  if (target !== undefined) {
    showPanel(target);
  }
}

export function panelSettled(process: RpcProcess): void {
  if (panelProcess === process) {
    scheduleHide();
  }
}

export function refreshPanel(): void {
  if (panelProcess !== null) {
    scheduleRender();
  }
}

function scheduleRender(): void {
  if (renderTimer !== null) {
    return;
  }
  renderTimer = hs.timer.doAfter(RENDER_SECONDS, () => {
    renderTimer = null;
    render();
  });
}

function panelText(process: RpcProcess): string {
  const status = process.statusText();
  const header = `${basename(process.root)}  ·  ${process.displayState}${panelPinned ? '  (pinned)' : ''}${status === '' ? '' : `  ·  ${status}`}`;
  const reply = process.reply
    .split('\n')
    .flatMap((line) => wrapLine(line, PANEL_COLUMNS))
    .slice(-settings().panelLines);
  const lines = [
    header,
    `› ${truncate(process.lastPrompt, TEXT_LENGTH)}`,
    ...process.tools
      .slice(-3)
      .map((tool) => `▸ ${truncate(tool, TEXT_LENGTH)}`),
    '',
    ...reply,
    ...[...process.widgets.values()].flat(),
  ];
  if (process.errorText !== undefined) {
    lines.push(`error: ${truncate(process.errorText, TEXT_LENGTH)}`);
  }
  return lines.join('\n');
}

function render(): void {
  if (panelProcess !== null && webPanelEnabled()) {
    renderWebPanel(panelProcess, panelPinned);
    return;
  }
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

export function destroyPanel(): void {
  renderTimer?.stop();
  renderTimer = null;
  hidePanel();
  destroyWebPanel();
  panel?.destroy();
  panel = null;
}
