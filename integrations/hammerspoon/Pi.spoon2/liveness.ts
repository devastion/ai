const QUERY_TIMEOUT_SECONDS = 1;
const PS = '/bin/sh';

let querying = false;
let results = new Map<number, boolean>();

function parseAlive(
  text: string,
  pids: ReadonlyArray<number>,
): Map<number, boolean> {
  const alive = new Set(
    text
      .split('\n')
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid)),
  );
  return new Map(pids.map((pid) => [pid, alive.has(pid)]));
}

export function queryAlive(
  pids: ReadonlyArray<number>,
  done: () => void,
): void {
  if (querying || pids.length === 0) {
    return;
  }
  querying = true;
  const list = pids.map((pid) => String(Math.trunc(pid))).join(',');
  hs.task
    .runAsync(PS, ['-c', `ps -o pid= -p ${list} 2>/dev/null; exit 0`], {
      timeout: QUERY_TIMEOUT_SECONDS,
    })
    .then((result) => {
      results = parseAlive(result.stdout, pids);
      done();
    })
    .catch(() => undefined)
    .finally(() => {
      querying = false;
    });
}

export function isAlive(pid: number): boolean {
  return results.get(pid) ?? true;
}

export function forgetLiveness(): void {
  results = new Map();
}
