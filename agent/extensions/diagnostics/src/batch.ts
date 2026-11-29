/** One batch of files for one key. Everyone who queued a file in the batch awaits `promise`. */
export type Run<R> = {
  readonly promise: Promise<R>;
  /** Files of the batch. Complete once the run has started. */
  readonly files: ReadonlySet<string>;
  /** True for exactly one caller: the one that gets the "new elsewhere" block. */
  claim: () => boolean;
};

/** The files queued for one key while the debounce window is open. */
export class Batch<R> {
  public readonly files = new Set<string>();
  public readonly controller = new AbortController();
  public readonly resolve: (value: R) => void;
  public readonly reject: (reason: unknown) => void;
  public readonly run: Run<R>;
  #waiters = 0;
  #aborted = 0;
  #claimed = false;

  public constructor() {
    const { promise, resolve, reject } = Promise.withResolvers<R>();
    this.resolve = resolve;
    this.reject = reject;
    this.run = { promise, files: this.files, claim: () => this.#claim() };
  }

  /** Adds `file`. The batch is cancelled when every signal that queued into it aborted. */
  public add(file: string, signal: AbortSignal | undefined): void {
    this.files.add(file);
    this.#waiters += 1;
    if (signal === undefined) {
      return;
    }
    if (signal.aborted) {
      this.#onAbort();
    } else {
      signal.addEventListener(
        'abort',
        () => {
          this.#onAbort();
        },
        { once: true },
      );
    }
  }

  #onAbort(): void {
    this.#aborted += 1;
    if (this.#aborted >= this.#waiters) {
      this.controller.abort();
    }
  }

  #claim(): boolean {
    const first = !this.#claimed;
    this.#claimed = true;
    return first;
  }
}
