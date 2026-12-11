import { appendFileSync, mkdirSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { LogRecord } from './logs.ts';
import type { Resource } from './otlp.ts';
import type { Span } from './recorder.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const EXTENSION = '.jsonl';

export function sessionFile(dir: string, sessionId: string): string {
  return join(dir, `${sessionId}${EXTENSION}`);
}

export function logsFile(dir: string, sessionId: string): string {
  return join(dir, `${sessionId}.logs${EXTENSION}`);
}

function appendLine(file: string, line: string): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${line}\n`);
}

export function appendSpan(file: string, span: Span, resource: Resource): void {
  appendLine(file, JSON.stringify({ ...span, resource }));
}

export function appendRecord(
  file: string,
  record: LogRecord,
  resource: Resource,
): void {
  appendLine(file, JSON.stringify({ ...record, resource }));
}

export async function deleteOldFiles(
  dir: string,
  days: number,
  now = Date.now(),
): Promise<void> {
  if (days === 0) {
    return;
  }
  let names: Array<string>;
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  const cutoff = now - days * DAY_MS;
  await Promise.all(
    names
      .filter((name) => name.endsWith(EXTENSION))
      .map(async (name) => {
        const path = join(dir, name);
        if ((await stat(path)).mtimeMs < cutoff) {
          await rm(path, { force: true });
        }
      }),
  );
}
