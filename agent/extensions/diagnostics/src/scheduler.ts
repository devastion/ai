/* oxlint-disable eslint/no-param-reassign -- AbortSignal and the per-key records are mutable by nature; the scheduler updates the records in place */
import { Batch } from './batch.ts';
import type { Run } from './batch.ts';

export type { Run } from './batch.ts';

export type Clock = {
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
};

type KeyState<R> = {
  next: Batch<R> | undefined;
  timer: unknown;
  /** The debounce window has elapsed, so the next batch may start. */
  due: boolean;
  running: boolean;
};

export type Runner<R> = (key: string, files: readonly string[], signal: AbortSignal) => Promise<R>;

/**
 * Debounces queued files per key and never runs two batches of one key at once. Files queued while
 * a batch runs go into the next batch, which starts when the current one ends, once the debounce
 * window has elapsed.
 */
export class Scheduler<R> {
  readonly #clock: Clock;
  readonly #debounceMs: () => number;
  readonly #runner: Runner<R>;
  readonly #keys = new Map<string, KeyState<R>>();
  readonly #inflight = new Set<AbortController>();

  public constructor(clock: Clock, debounceMs: () => number, runner: Runner<R>) {
    this.#clock = clock;
    this.#debounceMs = debounceMs;
    this.#runner = runner;
  }

  /**
   * Queues `file` for `key`. When every signal that queued into a batch aborts, the batch's child
   * process is cancelled.
   */
  public enqueue(key: string, file: string, signal: AbortSignal | undefined): Run<R> {
    const state = this.#state(key);
    const batch = state.next ?? new Batch<R>();
    state.next = batch;
    batch.add(file, signal);
    state.due = false;
    if (state.timer !== undefined) {
      this.#clock.clearTimeout(state.timer);
    }
    state.timer = this.#clock.setTimeout(() => {
      state.timer = undefined;
      state.due = true;
      this.#start(key, state);
    }, this.#debounceMs());
    return batch.run;
  }

  /** Aborts every running batch and drops pending timers. */
  public dispose(): void {
    for (const state of this.#keys.values()) {
      if (state.timer !== undefined) {
        this.#clock.clearTimeout(state.timer);
      }
      state.next?.controller.abort();
    }
    for (const controller of this.#inflight) {
      controller.abort();
    }
    this.#keys.clear();
  }

  #state(key: string): KeyState<R> {
    let state = this.#keys.get(key);
    if (state === undefined) {
      state = { next: undefined, timer: undefined, due: false, running: false };
      this.#keys.set(key, state);
    }
    return state;
  }

  #start(key: string, state: KeyState<R>): void {
    const batch = state.next;
    if (batch === undefined || !state.due || state.running) {
      return;
    }
    state.next = undefined;
    state.due = false;
    state.running = true;
    this.#inflight.add(batch.controller);
    void this.#settle(key, state, batch);
  }

  async #settle(key: string, state: KeyState<R>, batch: Batch<R>): Promise<void> {
    try {
      const result = await this.#runner(key, [...batch.files], batch.controller.signal);
      batch.resolve(result);
    } catch (error: unknown) {
      // The runner reports failures as values. A throw is a bug: surface it to the waiters.
      batch.reject(error);
    } finally {
      this.#inflight.delete(batch.controller);
      state.running = false;
      this.#start(key, state);
    }
  }
}
