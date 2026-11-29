import { createReadStream } from 'node:fs';
import { appendFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { isRecord } from '@devastion/pi-lib';
import { describeError } from '@devastion/pi-lib/config';

import type { MetricsRecord } from './record.ts';

export const MAX_BUFFER = 10_000;
const DAY_MS = 86_400_000;
const FILE_PATTERN = /^(?<day>\d{4}-\d{2}-\d{2})\.jsonl$/u;
const PAD_WIDTH = 2;

export type StoreFs = {
  readonly appendFile: (path: string, data: string) => Promise<void>;
  readonly mkdir: (path: string) => Promise<void>;
  readonly readdir: (path: string) => Promise<string[]>;
  /** Streams a file line by line. */
  readonly readLines: (path: string) => AsyncIterable<string>;
  readonly unlink: (path: string) => Promise<void>;
};

export const realFs: StoreFs = {
  appendFile: async (path, data) => {
    await appendFile(path, data);
  },
  mkdir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  readdir: async (path) => {
    const names = await readdir(path);
    return names;
  },
  readLines: (path) =>
    createInterface({
      input: createReadStream(path, { encoding: 'utf8' }),
      crlfDelay: Infinity,
    }),
  unlink: async (path) => {
    await unlink(path);
  },
};

export type StoreOptions = {
  readonly dir: string;
  readonly fs: StoreFs;
  readonly now: () => Date;
  /** Called at most once per `resetWarning`. */
  readonly warn: (message: string) => void;
};

export type Store = {
  add: (record: MetricsRecord) => void;
  flush: () => Promise<void>;
  /** Deletes this extension's own day files older than `retentionDays`. */
  prune: (retentionDays: number) => Promise<void>;
  resetWarning: () => void;
  size: () => number;
};

function pad2(n: number): string {
  return String(n).padStart(PAD_WIDTH, '0');
}

/** Local date, `YYYY-MM-DD`. */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Records grouped by their own day, in order, so a flush after midnight splits correctly. */
function groupByDay(
  batch: readonly MetricsRecord[],
  now: () => Date,
): Array<[string, MetricsRecord[]]> {
  const groups = new Map<string, MetricsRecord[]>();
  for (const record of batch) {
    const parsed = new Date(record.t);
    const day = dayOf(Number.isNaN(parsed.getTime()) ? now() : parsed);
    const group = groups.get(day) ?? [];
    group.push(record);
    groups.set(day, group);
  }
  return [...groups];
}

export function createStore(options: StoreOptions): Store {
  const { dir, fs, now, warn } = options;
  let buffer: MetricsRecord[] = [];
  let warned = false;
  let queue: Promise<void> = Promise.resolve();

  function warnOnce(error: unknown): void {
    if (warned) {
      return;
    }
    warned = true;
    try {
      warn(`metrics: cannot write to ${dir}: ${describeError(error)}`);
    } catch {
      // A failing warning must not break the flush queue.
    }
  }

  async function writeOut(): Promise<void> {
    if (buffer.length === 0) {
      return;
    }
    const batch = buffer;
    buffer = [];
    const groups = groupByDay(batch, now);
    let written = 0;
    try {
      await fs.mkdir(dir);
      for (const [day, records] of groups) {
        const text = `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
        // oxlint-disable-next-line eslint/no-await-in-loop -- day files are appended in order
        await fs.appendFile(join(dir, `${day}.jsonl`), text);
        written += records.length;
      }
    } catch (error: unknown) {
      // Keep the unwritten records, newest last; drop the oldest beyond the cap.
      buffer = [...batch.slice(written), ...buffer].slice(-MAX_BUFFER);
      warnOnce(error);
    }
  }

  return {
    add: (record) => {
      buffer.push(record);
      if (buffer.length > MAX_BUFFER) {
        buffer = buffer.slice(-MAX_BUFFER);
      }
    },
    flush: async () => {
      const previous = queue;
      queue = (async () => {
        try {
          await previous;
        } catch {
          // An earlier failure was already reported; this flush still runs.
        }
        await writeOut();
      })();
      await queue;
    },
    prune: async (retentionDays) => {
      const cutoff = dayOf(new Date(now().getTime() - retentionDays * DAY_MS));
      let names: string[];
      try {
        names = await fs.readdir(dir);
      } catch {
        // No directory yet: nothing to prune.
        return;
      }
      const expired = names.filter((name) => {
        const day = FILE_PATTERN.exec(name)?.groups?.['day'];
        return day !== undefined && day < cutoff;
      });
      await Promise.all(
        expired.map(async (name) => {
          try {
            await fs.unlink(join(dir, name));
          } catch {
            // Already gone or not removable: retention is best effort.
          }
        }),
      );
    },
    resetWarning: () => {
      warned = false;
    },
    size: () => buffer.length,
  };
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    // A malformed line is skipped (metrics spec §6).
    return undefined;
  }
}

function isRecordLine(value: unknown): value is MetricsRecord {
  return isRecord(value) && typeof value['type'] === 'string' && typeof value['t'] === 'string';
}

/** Streams the day files from `sinceDay` on, line by line. Lines that do not parse are skipped. */
export async function* readRecords(
  dir: string,
  sinceDay: string,
  fs: Pick<StoreFs, 'readdir' | 'readLines'> = realFs,
): AsyncGenerator<MetricsRecord> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  const files = names
    .filter((name) => {
      const day = FILE_PATTERN.exec(name)?.groups?.['day'];
      return day !== undefined && day >= sinceDay;
    })
    .toSorted();
  for (const name of files) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- files are read in order, streaming
    for await (const line of fs.readLines(join(dir, name))) {
      const parsed = parseLine(line);
      if (isRecordLine(parsed)) {
        yield parsed;
      }
    }
  }
}
