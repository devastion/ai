/** Runs `task` at most once per interval; a request inside the window runs once at its end. */
export class Throttle {
  private readonly task: () => Promise<void>;
  private readonly interval: () => number;
  private readonly onError: (error: unknown) => void;
  private lastStart = Number.NEGATIVE_INFINITY;
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private again: 'none' | 'throttled' | 'now' = 'none';

  public constructor(
    task: () => Promise<void>,
    interval: () => number,
    onError: (error: unknown) => void,
  ) {
    this.task = task;
    this.interval = interval;
    this.onError = onError;
  }

  /** Throttled request. */
  public request(): void {
    if (this.running) {
      this.again = this.again === 'now' ? 'now' : 'throttled';
      return;
    }
    if (this.timer !== undefined) {
      return;
    }
    const wait = this.lastStart + this.interval() - Date.now();
    if (wait <= 0) {
      this.start();
    } else {
      this.timer = setTimeout(() => {
        this.start();
      }, wait);
    }
  }

  /** Immediate request that ignores the window; coalesced into one rerun while a run is active. */
  public now(): void {
    if (this.running) {
      this.again = 'now';
      return;
    }
    this.start();
  }

  public cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.again = 'none';
  }

  private start(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.running = true;
    this.lastStart = Date.now();
    // oxlint-disable-next-line promise/prefer-await-to-then -- fire and forget; failures go to onError
    this.execute().catch(this.onError);
  }

  private async execute(): Promise<void> {
    try {
      await this.task();
    } finally {
      this.running = false;
      const next = this.again;
      this.again = 'none';
      if (next === 'now') {
        this.now();
      } else if (next === 'throttled') {
        this.request();
      }
    }
  }
}
