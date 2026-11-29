/** Serialises tasks in call order; a failed task must not block the next one. */
export class CallQueue {
  private tail: Promise<unknown> = Promise.resolve();

  public async run<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    const result = (async (): Promise<T> => {
      try {
        await previous;
      } catch {
        // The failure belongs to its own caller.
      }
      return task();
    })();
    this.tail = result;
    const value = await result;
    return value;
  }
}
