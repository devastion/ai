import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WAIT_TIMEOUT_MS = 30_000;

export function stateDir() {
  return join(process.env.TMPDIR || '/tmp', 'web-browser-skill');
}

function stateFile() {
  return join(stateDir(), 'state.json');
}

export function readState() {
  try {
    return JSON.parse(readFileSync(stateFile(), 'utf8'));
  } catch {
    return undefined;
  }
}

export function writeState(state) {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(stateFile(), JSON.stringify(state));
}

export function clearState() {
  rmSync(stateFile(), { force: true });
}

export async function connect(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  const page = (await response.json()).find((target) => target.type === 'page');
  if (!page) {
    throw new Error(`no page target on port ${port}`);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener(
      'error',
      () => reject(new Error('cannot open the DevTools socket')),
      { once: true },
    );
  });

  let nextId = 1;
  const calls = new Map();
  const waiters = new Map();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== undefined) {
      const call = calls.get(message.id);
      calls.delete(message.id);
      if (message.error) {
        call.reject(new Error(message.error.message));
      } else {
        call.resolve(message.result);
      }
      return;
    }
    const waiting = waiters.get(message.method);
    if (waiting) {
      waiters.delete(message.method);
      waiting.resolve(message.params);
    }
  });

  socket.addEventListener('close', () => {
    const error = new Error('DevTools connection closed');
    for (const call of calls.values()) {
      call.reject(error);
    }
    calls.clear();
    for (const waiting of waiters.values()) {
      waiting.reject(error);
    }
    waiters.clear();
  });

  return {
    send(method, params = {}) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        calls.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    waitFor(method) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(method);
          reject(new Error(`timed out waiting for ${method}`));
        }, WAIT_TIMEOUT_MS);
        waiters.set(method, {
          resolve: (params) => {
            clearTimeout(timer);
            resolve(params);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
      });
    },
    close() {
      socket.close();
    },
  };
}

export async function connectRunning() {
  const state = readState();
  if (!state) {
    throw new Error('no browser is running: start it with start.js');
  }
  return connect(state.port);
}
