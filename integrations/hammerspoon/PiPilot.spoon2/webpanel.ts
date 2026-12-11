import { basename } from './format.js';
import { escapeText, renderMarkdown } from './markdown.js';
import { settings } from './settings.js';
import type { RpcProcess } from './rpc.js';

const MIN_MACOS_MAJOR = 26;
const PANEL_WIDTH = 440;
const PANEL_HEIGHT = 300;
const PANEL_MARGIN = 16;
const PANEL_TOP = 40;
const PROMPT_WIDTH = 520;
const PROMPT_HEIGHT = 260;

interface PanelHandlers {
  pin: () => void;
  hide: () => void;
}

export interface PromptSpec {
  placeholder: string;
  prefill?: string;
}

let panelShell: HSUIWindow | null = null;
let panelView: UIWebView | null = null;
let handlers: PanelHandlers | null = null;
let promptShell: HSUIWindow | null = null;
let promptView: UIWebView | null = null;
let promptDone: ((value: string | null) => void) | null = null;

export function webPanelEnabled(): boolean {
  const style = settings().panelStyle;
  if (style === 'canvas') {
    return false;
  }
  return (hs.appinfo.osVersionParts['major'] ?? 0) >= MIN_MACOS_MAJOR;
}

function panelDocument(process: RpcProcess, pinned: boolean): string {
  const tools = process.tools
    .slice(-3)
    .map((tool) => `<div>▸ ${escapeText(tool)}</div>`)
    .join('');
  const widgets = [...process.widgets.values()]
    .flat()
    .map((line) => `<div>${escapeText(line)}</div>`)
    .join('');
  const status = process.statusText();
  const error =
    process.errorText === undefined
      ? ''
      : `<div class="error">error: ${escapeText(process.errorText)}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:12px;background:rgba(20,20,26,0.92);color:#fff;font:12px Menlo,monospace;overflow:auto}
.head{display:flex;justify-content:space-between;font-weight:bold;margin-bottom:6px}
button{background:#333;color:#fff;border:0;border-radius:4px;margin-left:4px}
.prompt{color:#9cf;margin-bottom:6px}.tools{color:#aaa;margin-bottom:6px}
.heading{font-weight:bold;margin-top:6px}.error{color:#f88}
pre{background:#000;padding:6px;overflow:auto}code{background:#222;padding:0 2px}
</style></head><body>
<div class="head"><span>${escapeText(basename(process.root))} · ${escapeText(process.displayState)}${pinned ? ' (pinned)' : ''}${status === '' ? '' : ` · ${escapeText(status)}`}</span>
<span><button onclick="webkit.messageHandlers.pin.postMessage(null)">pin</button><button onclick="webkit.messageHandlers.hide.postMessage(null)">×</button></span></div>
<div class="prompt">› ${escapeText(process.lastPrompt)}</div>
<div class="tools">${tools}</div>
<div>${renderMarkdown(process.reply)}</div>
<div class="tools">${widgets}</div>
${error}
<script>window.scrollTo(0, document.body.scrollHeight)</script>
</body></html>`;
}

function ensurePanel(): void {
  if (panelView !== null) {
    return;
  }
  const view = hs.ui.webview();
  view.onMessage('pin', () => {
    handlers?.pin();
    return null;
  });
  view.onMessage('hide', () => {
    handlers?.hide();
    return null;
  });
  const screen = hs.screen.main()?.frame;
  const x =
    screen === undefined || screen === null
      ? 0
      : screen.x + screen.w - PANEL_WIDTH - PANEL_MARGIN;
  const y = screen === undefined || screen === null ? 0 : screen.y + PANEL_TOP;
  panelView = view;
  panelShell = hs.ui
    .window({ x, y, w: PANEL_WIDTH, h: PANEL_HEIGHT })
    .titled(false)
    .level('floating')
    .webview(view);
}

export function showWebPanel(
  process: RpcProcess,
  pinned: boolean,
  actions: PanelHandlers,
): void {
  handlers = actions;
  ensurePanel();
  renderWebPanel(process, pinned);
  panelShell?.show();
}

export function renderWebPanel(process: RpcProcess, pinned: boolean): void {
  panelView?.loadHTML(panelDocument(process, pinned));
}

export function hideWebPanel(): void {
  panelShell?.hide();
}

export function destroyWebPanel(): void {
  panelShell?.destroy();
  panelShell = null;
  panelView = null;
  handlers = null;
}

function promptDocument(spec: PromptSpec): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:10px;background:#1c1c22;color:#fff;font:13px -apple-system,sans-serif;height:100vh;box-sizing:border-box;display:flex;flex-direction:column}
textarea{flex:1;background:#101014;color:#fff;border:1px solid #333;border-radius:6px;padding:8px;font:13px Menlo,monospace;resize:none}
.hint{color:#888;margin-top:6px;font-size:11px}
</style></head><body>
<textarea id="t" placeholder="${escapeText(spec.placeholder)}" autofocus>${escapeText(spec.prefill ?? '')}</textarea>
<div class="hint">⌘Return sends · Escape cancels</div>
<script>
const t = document.getElementById('t');
t.focus();
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { webkit.messageHandlers.cancel.postMessage(null); }
  if (event.key === 'Enter' && event.metaKey) { webkit.messageHandlers.submit.postMessage(t.value); }
});
</script>
</body></html>`;
}

function ensurePrompt(): void {
  if (promptView !== null) {
    return;
  }
  const view = hs.ui.webview();
  view.onMessage('submit', (body: unknown) => {
    const value = typeof body === 'string' ? body : '';
    promptDone?.(value.trim() === '' ? null : value);
    return null;
  });
  view.onMessage('cancel', () => {
    promptDone?.(null);
    return null;
  });
  const screen = hs.screen.main()?.frame;
  const x =
    screen === undefined || screen === null
      ? 0
      : screen.x + (screen.w - PROMPT_WIDTH) / 2;
  const y =
    screen === undefined || screen === null
      ? 0
      : screen.y + (screen.h - PROMPT_HEIGHT) / 2;
  promptView = view;
  promptShell = hs.ui
    .window({ x, y, w: PROMPT_WIDTH, h: PROMPT_HEIGHT })
    .titled(false)
    .level('floating')
    .webview(view);
}

export function askMultiline(spec: PromptSpec): Promise<string | null> {
  return new Promise((resolve) => {
    promptDone?.(null);
    promptDone = (value) => {
      promptDone = null;
      promptShell?.hide();
      resolve(value);
    };
    ensurePrompt();
    promptView?.loadHTML(promptDocument(spec));
    promptShell?.show();
  });
}
