export type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

/** A promise that the test resolves by hand, to control when async work finishes. */
export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {
    // Replaced below by the promise executor.
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
