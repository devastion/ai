export async function pool<T, R>(
  items: ReadonlyArray<T>,
  workers: number,
  work: (item: T) => Promise<R>,
): Promise<Array<R>> {
  const results: Array<R> = Array.from({ length: items.length });
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(workers, items.length)) },
      worker,
    ),
  );
  return results;
}
