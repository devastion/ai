async function swallow(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // The caller of `run` receives the failure; the queue only needs to know the job ended.
  }
}

/** Runs jobs one after another, whether earlier ones succeed or fail. */
export class SerialQueue {
  private tail: Promise<void> = Promise.resolve();

  public async run<A extends unknown[], T>(
    job: (...args: A) => Promise<T>,
    ...args: A
  ): Promise<T> {
    const current = this.execute(this.tail, job, args);
    this.tail = swallow(current);
    const result = await current;
    return result;
  }

  public async idle(): Promise<void> {
    await this.tail;
  }

  // oxlint-disable-next-line class-methods-use-this -- groups the wait and the job in one promise
  private async execute<A extends unknown[], T>(
    previous: Promise<void>,
    job: (...args: A) => Promise<T>,
    args: A,
  ): Promise<T> {
    await previous;
    const result = await job(...args);
    return result;
  }
}
