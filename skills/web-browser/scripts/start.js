#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { clearState, readState, stateDir, writeState } from './cdp.js';

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];
const READY_TIMEOUT_MS = 10_000;
const POLL_MS = 200;

const headed = process.argv.includes('--headed');
const port = Number(process.env.BROWSER_DEBUG_PORT || 9222);

function chromeBinary() {
  if (process.env.BROWSER_BIN) {
    return process.env.BROWSER_BIN;
  }
  const found = CHROME_PATHS.find((path) => existsSync(path));
  if (found === undefined) {
    throw new Error(
      'Chrome not found: set BROWSER_BIN to a Chrome or Chromium binary',
    );
  }
  return found;
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function terminate(pid) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') {
      throw error;
    }
  }
}

async function answers() {
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (await answers()) {
    const state = readState();
    if (state?.port === port && isAlive(state.pid)) {
      process.stdout.write(
        `already running on port ${port} (pid ${state.pid})\n`,
      );
      return;
    }
    throw new Error(
      `port ${port} is in use by a browser this skill did not start: set BROWSER_DEBUG_PORT to another port`,
    );
  }

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(stateDir(), 'profile')}`,
    '--no-first-run',
    'about:blank',
  ];
  if (!headed) {
    args.push('--headless=new');
  }
  const child = spawn(chromeBinary(), args, {
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', (error) => {
    console.error(error.message);
    process.exit(1);
  });
  child.unref();
  writeState({ pid: child.pid, port });

  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (!(await answers())) {
    if (Date.now() >= deadline) {
      clearState();
      terminate(child.pid);
      throw new Error(
        `Chrome did not open port ${port} within ${READY_TIMEOUT_MS / 1000} seconds`,
      );
    }
    await sleep(POLL_MS);
  }
  process.stdout.write(`started on port ${port} (pid ${child.pid})\n`);
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
