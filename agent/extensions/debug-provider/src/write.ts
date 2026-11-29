/* oxlint-disable unicorn/no-null -- a failed write leaves `file` and `requestFile` null in the summary */
import { join } from 'node:path';

import { describeError } from '@devastion/pi-lib';

import type { CaptureBuffer } from './buffer.ts';
import { captureFileName, requestFileName, writeFiles } from './store.ts';
import type { StoreFs } from './store.ts';
import type { Summary } from './summary.ts';

export type WriteResult = {
  /** The summary with its file paths, or with `file: null` when the write failed. */
  readonly summary: Summary;
  readonly error: string | undefined;
};

/** The capture file: header line, one line per event, footer line with the summary. */
function captureContent(summary: Summary, buffer: CaptureBuffer): string {
  const header = JSON.stringify({
    provider: summary.provider,
    api: summary.api,
    model: summary.model,
    startedAt: new Date(buffer.startedAt).toISOString(),
  });
  return `${[header, ...buffer.lines, JSON.stringify({ summary })].join('\n')}\n`;
}

/** Writes the capture file (and the request file) of one assistant message into `dir`. */
export async function writeCapture(
  fs: StoreFs,
  dir: string,
  summary: Summary,
  buffer: CaptureBuffer,
): Promise<WriteResult> {
  const file = join(dir, captureFileName(summary.n, summary.provider, summary.model));
  const requestFile = buffer.request === undefined ? null : join(dir, requestFileName(summary.n));
  const planned: Summary = { ...summary, file, requestFile };
  const files = [{ path: file, content: captureContent(planned, buffer) }];
  if (requestFile !== null && buffer.request !== undefined) {
    files.push({ path: requestFile, content: buffer.request });
  }
  try {
    await writeFiles(fs, dir, files);
    return { summary: planned, error: undefined };
  } catch (error: unknown) {
    return { summary: { ...summary, file: null, requestFile: null }, error: describeError(error) };
  }
}
