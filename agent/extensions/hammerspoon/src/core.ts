import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { pollInbox, postEvent, readBridgeJson, registerSession, request } from './bridge.ts';
import { createCommandRegistry, readInbox } from './commands.ts';
import { readConfig } from './config.ts';
import { createInFlight } from './inflight.ts';
import {
  buildSession,
  lastAssistant,
  MAX_FIELD_LENGTH,
  runError,
  SUMMARY_LENGTH,
} from './session.ts';
import { createShutdown, uniqueEndpoints } from './shutdown.ts';
import type { Removal } from './shutdown.ts';
import type { CommandHandler, Config, LoadConfig, QueuedEvent, Session } from './types.ts';
import { delay, logError, logWarn, nonEmpty } from './util.ts';

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const BACKOFF_FACTOR = 2;
const POLL_TIMEOUT_MS = 30_000;
export { SHUTDOWN_SETTLE_MS } from './shutdown.ts';
const HTTP_NO_CONTENT = 204;
const MAX_QUEUED_EVENTS = 100;

export type CoreOptions = {
  /** Whether `agent_end` carries the summary and asks for a notification. Read at send time. */
  beaconEnabled?: () => boolean;
  /** Events wait for this before the first post, so feature flags are known. */
  ready?: Promise<void>;
  loadConfig?: LoadConfig;
  /** Runs synchronously when shutdown starts, before any network cleanup is awaited. */
  onStop?: () => void;
};

/** One extension instance's bridge client. Nothing in it is shared with another instance. */
export type Core = {
  getSession: () => Session | null;
  registerCommandHandler: (type: string, fn: CommandHandler) => void;
  bridgeRpc: <T>(method: string, payload: unknown, timeoutMs: number) => Promise<T>;
};

/**
 * Installs the bridge client. All state lives in this call, so an instance left over from before
 * a `/reload` cannot change or read the state of the instance that replaced it.
 */
export function installCore(pi: ExtensionAPI, options: CoreOptions = {}): Core {
  const beaconEnabled = options.beaconEnabled ?? ((): boolean => true);
  const featureReady = options.ready ?? Promise.resolve();
  const loadConfig = options.loadConfig ?? readConfig;
  const commands = createCommandRegistry();
  const inFlight = createInFlight();
  const shutdown = createShutdown(inFlight);

  let session: Session | null = null;
  let config: Config | null = null;
  // Every endpoint that may have accepted a registration, including timed-out attempts.
  let endpoints: Config[] = [];
  let controller: AbortController | null = null;
  let generation = 0;
  let outage = false;
  let runStarted = 0;
  let summary = '';
  let registered = false;
  let flushing = false;
  let eventQueue: QueuedEvent[] = [];

  function report(error: unknown): void {
    if (!outage) {
      logError('[hs-bridge] unavailable:', error instanceof Error ? error.message : String(error));
      outage = true;
    }
  }

  function isCurrent(current: number, signal: AbortSignal): boolean {
    return !signal.aborted && generation === current;
  }

  async function poll(c: Config, s: Session, current: number, signal: AbortSignal): Promise<void> {
    while (isCurrent(current, signal)) {
      const pollSignal = AbortSignal.any([signal, AbortSignal.timeout(POLL_TIMEOUT_MS)]);
      const response = await pollInbox(c, s.sessionId, pollSignal);
      if (response.status !== HTTP_NO_CONTENT) {
        const batch = await readInbox(response);
        if (!isCurrent(current, signal)) {
          return;
        }
        commands.dispatch(batch);
      }
    }
  }

  function flushConfig(current: number, signal: AbortSignal): Config | null {
    return isCurrent(current, signal) && registered ? config : null;
  }

  async function drainQueue(current: number, signal: AbortSignal): Promise<void> {
    let backoff = INITIAL_BACKOFF_MS;
    let c = flushConfig(current, signal);
    while (c) {
      const [item] = eventQueue;
      if (!item) {
        return;
      }
      try {
        await inFlight.track(postEvent(c, item));
        if (current !== generation) {
          return;
        }
        if (eventQueue[0] === item) {
          eventQueue.shift();
        }
        backoff = INITIAL_BACKOFF_MS;
      } catch (error) {
        report(error);
        await delay(backoff, signal);
        backoff = Math.min(backoff * BACKOFF_FACTOR, MAX_BACKOFF_MS);
      }
      c = flushConfig(current, signal);
    }
  }

  async function flushEvents(current: number, signal: AbortSignal): Promise<void> {
    if (flushing) {
      return;
    }
    flushing = true;
    try {
      await featureReady;
      await drainQueue(current, signal);
    } finally {
      flushing = false;
      if (registered && controller && eventQueue.length > 0) {
        void flushEvents(generation, controller.signal);
      }
    }
  }

  function send(type: string, data?: () => Record<string, unknown>): void {
    if (!session) {
      return;
    }
    const item: QueuedEvent = {
      sessionId: session.sessionId,
      type,
      ts: new Date().toISOString(),
      ...(data ? { data } : {}),
    };
    eventQueue.push(item);
    if (eventQueue.length > MAX_QUEUED_EVENTS) {
      eventQueue.shift();
      logWarn('[hs-bridge] event queue overflow');
    }
    if (registered && controller) {
      void flushEvents(generation, controller.signal);
    }
  }

  /** Registers `s`. Returns the config, or null when the run ended meanwhile. */
  async function register(
    s: Session,
    current: number,
    signal: AbortSignal,
  ): Promise<Config | null> {
    const c = await loadConfig();
    // Shutdown or a new session_start during the config read: do not register a dead session.
    if (!isCurrent(current, signal)) {
      return null;
    }
    // Set before the POST, as in the source, so a shutdown during the POST still sends DELETE.
    config = c;
    endpoints = uniqueEndpoints([...endpoints, c]);
    await inFlight.track(registerSession(c, s));
    if (!isCurrent(current, signal)) {
      return null;
    }
    registered = true;
    void flushEvents(current, signal);
    outage = false;
    return c;
  }

  async function loop(s: Session, current: number, signal: AbortSignal): Promise<void> {
    let backoff = INITIAL_BACKOFF_MS;
    while (isCurrent(current, signal)) {
      try {
        const c = await register(s, current, signal);
        if (c === null) {
          return;
        }
        backoff = INITIAL_BACKOFF_MS;
        await poll(c, s, current, signal);
      } catch (error) {
        if (!isCurrent(current, signal)) {
          return;
        }
        registered = false;
        config = null;
        report(error);
        await delay(backoff, signal);
        backoff = Math.min(backoff * BACKOFF_FACTOR, MAX_BACKOFF_MS);
      }
    }
  }

  /** Stops every loop of this instance. Returns what the DELETE needs, if it is due. */
  function stop(): Removal | null {
    const s = session;
    const targets = endpoints;
    ++generation;
    controller?.abort();
    controller = null;
    session = null;
    config = null;
    endpoints = [];
    registered = false;
    eventQueue = [];
    return s && targets.length > 0 ? { s, endpoints: targets } : null;
  }

  async function bridgeRpc<T>(method: string, payload: unknown, timeoutMs: number): Promise<T> {
    const c = config ?? (await loadConfig());
    const id = session?.sessionId;
    const suffix = nonEmpty(id) ? `?sessionId=${encodeURIComponent(id)}` : '';
    const response = await request(
      c,
      `/v1/rpc/${encodeURIComponent(method)}${suffix}`,
      { method: 'POST', body: JSON.stringify(payload) },
      timeoutMs,
    );
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the caller names the RPC result type; the bridge returns untyped JSON
    return (await readBridgeJson(response)) as T;
  }

  pi.on('session_start', (_event, ctx) => {
    controller?.abort();
    registered = false;
    endpoints = [];
    eventQueue = [];
    const s = buildSession(pi, ctx);
    session = s;
    controller = new AbortController();
    const current = ++generation;
    void loop(s, current, controller.signal);
  });
  pi.on('agent_start', () => {
    runStarted = Date.now();
    summary = '';
    send('agent_start');
  });
  pi.on('message_end', (event) => {
    const m = event.message;
    if (m.role === 'assistant') {
      summary = m.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join(' ')
        .replaceAll(/\s+/gu, ' ')
        .slice(0, SUMMARY_LENGTH);
    }
  });
  pi.on('agent_settled', (event, ctx) => {
    const error = runError(event.aborted, lastAssistant(ctx));
    const durationMs = runStarted ? Date.now() - runStarted : 0;
    const finalSummary = summary;
    send('agent_end', () => ({
      durationMs,
      error,
      summary: beaconEnabled() ? finalSummary : '',
      notify: beaconEnabled(),
    }));
  });
  pi.on('turn_end', () => {
    send('turn_end');
  });
  pi.on('tool_execution_start', (event) => {
    send('tool_execution_start', () => ({ toolName: event.toolName.slice(0, MAX_FIELD_LENGTH) }));
  });
  pi.on('tool_execution_end', (event) => {
    send('tool_execution_end', () => ({ toolName: event.toolName.slice(0, MAX_FIELD_LENGTH) }));
  });
  // Pi awaits this handler before it loads the replacement runtime, so the DELETE is answered (or
  // has timed out) before the next instance registers. See README "Lifecycle" for what remains.
  // A second shutdown during the cleanup awaits the same cleanup.
  pi.on('session_shutdown', async () => {
    const due = stop();
    options.onStop?.();
    await shutdown(due);
  });

  return {
    getSession: () => session,
    registerCommandHandler: commands.register,
    bridgeRpc,
  };
}
