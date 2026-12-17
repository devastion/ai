import { chmodSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import headless from '@xterm/headless';
import type { Terminal, Terminal as XtermTerminal } from '@xterm/xterm';
import { spawn } from 'node-pty';

import { sessionFile } from './session.ts';
import type { Session } from './session.ts';

const { Terminal: HeadlessTerminal } = headless;

declare global {
  interface Window {
    Terminal: typeof XtermTerminal;
    terminal: Terminal;
    writeTerminal: (chunk: string) => Promise<void>;
    writePty: (data: string) => void;
    terminalInput: { dispose: () => void };
  }
}

const root = resolve(import.meta.dirname, '../..');
const output = join(root, 'apps/docs/screenshots');
const scenarios = [
  'welcome',
  'conversation',
  'tools',
  'editor',
  'reader',
  'palette',
  'ui-preview',
] as const;
const selected = process.argv[2];
function isSession(value: string): value is Session {
  return scenarios.some((scenario) => scenario === value);
}
if (selected && !isSession(selected)) {
  throw new Error(`Unknown screenshot: ${selected}`);
}

const columns = Number(process.env.PI_SCREENSHOT_COLS ?? 120);
const rows = Number(process.env.PI_SCREENSHOT_ROWS ?? 36);
if (
  !Number.isInteger(columns) ||
  columns < 40 ||
  columns > 240 ||
  !Number.isInteger(rows) ||
  rows < 15 ||
  rows > 100
) {
  throw new Error('Invalid terminal size');
}

if (process.platform === 'darwin') {
  const helper = join(
    root,
    'node_modules/node-pty/prebuilds',
    `darwin-${process.arch}`,
    'spawn-helper',
  );
  const stat = statSync(helper, { throwIfNoEntry: false });
  if (stat?.isFile() && !(stat.mode & 0o100)) {
    chmodSync(helper, (stat.mode & 0o777) | 0o100);
  }
}

process.env.PLAYWRIGHT_BROWSERS_PATH = join(
  root,
  'node_modules/.cache/ms-playwright',
);
const { chromium } = await import('playwright');
const temp = await mkdtemp(join(tmpdir(), 'pi-screenshots-'));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: columns * 10 + 64, height: rows * 22 + 64 },
    deviceScaleFactor: 2,
  });
  const mono = await readFile(
    join(
      root,
      'node_modules/@fontsource/maple-mono/files/maple-mono-latin-400-normal.woff2',
    ),
  );
  const symbols = await readFile(
    join(import.meta.dirname, 'symbols-nerd-font-mono.ttf'),
  );
  const xtermCss = await readFile(
    join(root, 'node_modules/@xterm/xterm/css/xterm.css'),
    'utf8',
  );
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:MapleMono;src:url(data:font/woff2;base64,${mono.toString('base64')})}@font-face{font-family:Symbols;src:url(data:font/ttf;base64,${symbols.toString('base64')})}${xtermCss}html,body{margin:0;background:#111827}body{display:grid;place-items:center;min-height:100vh}.window{padding:24px;border-radius:12px;background:#1a1b26;box-shadow:0 20px 70px #0008}.bar{height:20px;margin-bottom:16px;color:#565f89;font:12px sans-serif}.terminal{width:${columns * 8.4}px;height:${rows * 16.8}px;background:#1a1b26}.xterm,.xterm-viewport,.xterm-screen{padding:0!important;background:#1a1b26!important}</style><main class="window"><div class="bar">● &nbsp; ● &nbsp; ● <span style="float:right">pi · devastion</span></div><div class="terminal" id="terminal"></div></main>`,
  );
  await page.addScriptTag({
    path: join(root, 'node_modules/@xterm/xterm/lib/xterm.js'),
  });
  await page.evaluate(
    ({ columns, rows }) => {
      const terminal = new window.Terminal({
        cols: columns,
        rows,
        fontFamily: 'MapleMono, Symbols, monospace',
        fontSize: 14,
        lineHeight: 1.2,
        cursorBlink: false,
        theme: {
          background: '#1a1b26',
          foreground: '#c0caf5',
          cursor: '#c0caf5',
          black: '#15161e',
          red: '#f7768e',
          green: '#9ece6a',
          yellow: '#e0af68',
          blue: '#7aa2f7',
          magenta: '#bb9af7',
          cyan: '#7dcfff',
          white: '#a9b1d6',
          brightBlack: '#414868',
          brightRed: '#f7768e',
          brightGreen: '#9ece6a',
          brightYellow: '#e0af68',
          brightBlue: '#7aa2f7',
          brightMagenta: '#bb9af7',
          brightCyan: '#7dcfff',
          brightWhite: '#c0caf5',
        },
      });
      const terminalElement = document.getElementById('terminal');
      if (!terminalElement) {
        throw new Error('Screenshot terminal element is missing.');
      }
      terminal.open(terminalElement);
      window.terminal = terminal;
    },
    { columns, rows },
  );
  let activePty: ReturnType<typeof spawn> | undefined;
  await page.exposeFunction('writeTerminal', async (chunk: string) => {
    await page.evaluate((value) => window.terminal.write(value), chunk);
  });
  await page.exposeFunction('writePty', (data: string) => {
    activePty?.write(data);
  });
  await page.evaluate(() => {
    window.terminalInput = window.terminal.onData((data) =>
      window.writePty(data),
    );
  });

  const sessionDirectory = join(temp, 'session');
  const configDirectory = join(temp, 'config');
  const workspace = join(temp, 'api');
  await mkdir(sessionDirectory, { recursive: true });
  await mkdir(workspace, { recursive: true });
  await mkdir(configDirectory, { recursive: true });
  const scenarioNames: ReadonlyArray<Session> =
    selected && isSession(selected) ? [selected] : scenarios;
  for (const scenario of scenarioNames) {
    await page.evaluate(() => window.terminal.reset());
    const session = join(sessionDirectory, `${scenario}.jsonl`);
    await writeFile(session, sessionFile(workspace, scenario));
    let outputBuffer = '';
    const emulator = new HeadlessTerminal({
      cols: columns,
      rows,
      allowProposedApi: true,
    });
    const pty = spawn(
      process.execPath,
      [
        'node_modules/@earendil-works/pi-coding-agent/dist/cli.js',
        '--session',
        session,
        '--name',
        'api-service',
        '--model',
        'openai/gpt-5',
        '--no-extensions',
        '-e',
        'apps/pi/extensions/header.ts',
        '-e',
        'apps/pi/extensions/statusline.ts',
        '-e',
        'apps/pi/extensions/editor/index.ts',
        '-e',
        'apps/pi/extensions/commands.ts',
        '-e',
        'apps/pi/extensions/ui-preview.ts',
        '--no-context-files',
        '--no-tools',
        '--offline',
        '--no-approve',
      ],
      {
        name: 'xterm-256color',
        cols: columns,
        rows,
        cwd: root,
        env: {
          PATH: process.env.PATH,
          HOME: temp,
          PI_CODING_AGENT_DIR: configDirectory,
          PI_OFFLINE: '1',
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
        },
      },
    );
    pty.onData((chunk) => {
      outputBuffer += chunk;
      emulator.write(chunk);
      void page
        .evaluate((value) => window.writeTerminal(value), chunk)
        .catch(() => {});
    });
    activePty = pty;
    let exitCode: number | undefined;
    const exited = new Promise<void>((resolve) => {
      pty.onExit(({ exitCode: code }) => {
        exitCode = code;
        resolve();
      });
    });
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && !outputBuffer.includes('api-service')) {
      await sleep(100);
    }
    await sleep(2200);
    if (!outputBuffer) {
      pty.kill();
      throw new Error(`Pi produced no terminal output for ${scenario}`);
    }
    const command =
      scenario === 'reader'
        ? '/vim'
        : scenario === 'palette'
          ? '/palette'
          : scenario === 'ui-preview'
            ? '/ui-preview'
            : undefined;
    if (scenario === 'editor') {
      pty.write('Can you trace the missing PORT=0 behavior?');
      await sleep(250);
    }
    if (command) {
      pty.write(`${command}\r`);
      await sleep(1200);
    }
    await new Promise<void>((resolve) => {
      emulator.write('', () => resolve());
    });
    const activeScreen = Array.from(
      { length: rows },
      (_, row) =>
        emulator.buffer.active
          .getLine(emulator.buffer.active.viewportY + row)
          ?.translateToString(true) ?? '',
    ).join('\n');
    const expected =
      scenario === 'reader'
        ? 'Vim transcript'
        : scenario === 'palette'
          ? 'Commands'
          : scenario === 'ui-preview'
            ? 'Design language'
            : scenario === 'tools'
              ? 'read src/config.ts'
              : scenario === 'conversation'
                ? 'PORT=0'
                : scenario === 'editor'
                  ? 'Can you trace the missing PORT=0 behavior?'
                  : 'api-service';
    if (!activeScreen.includes(expected)) {
      pty.kill();
      emulator.dispose();
      throw new Error(
        `Screenshot ${scenario} did not reach expected screen content: ${expected}`,
      );
    }
    const safeOutput = outputBuffer.replaceAll(root, '/workspace');
    if (safeOutput !== outputBuffer) {
      await page.evaluate(
        (output) =>
          new Promise<void>((resolve) => {
            window.terminalInput.dispose();
            window.terminal.reset();
            window.terminal.write(output, () => resolve());
          }),
        safeOutput,
      );
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });
    });
    await page.screenshot({
      path: join(output, `${scenario}.png`),
      animations: 'disabled',
    });
    pty.write('\u0003');
    await Promise.race([exited, sleep(1500)]);
    if (exitCode === undefined) {
      pty.kill();
    }
    emulator.dispose();
  }
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
