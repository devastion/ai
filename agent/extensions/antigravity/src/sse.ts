const NEWLINE = '\n';
const DATA_PREFIX = 'data:';

export type SseParser = {
  /** Feeds bytes; returns the `data` payloads of the events completed by them. */
  readonly push: (chunk: Uint8Array) => string[];
  /** Ends the stream; returns the event that was still open, if any. */
  readonly flush: () => string[];
};

/**
 * Incremental SSE decoder. Lines end in LF, CR or CRLF; an event ends at a blank line; the data
 * lines of one event join with LF. Comments and other fields are ignored. A multi-byte character
 * split across chunks is decoded whole.
 */
export function createSseParser(): SseParser {
  const decoder = new TextDecoder('utf-8');
  let pending = '';
  let data: string[] = [];

  function endEvent(out: string[]): void {
    if (data.length > 0) {
      out.push(data.join(NEWLINE));
      data = [];
    }
  }

  function handleLine(line: string, out: string[]): void {
    if (line === '') {
      endEvent(out);
    } else if (line.startsWith(DATA_PREFIX)) {
      const value = line.slice(DATA_PREFIX.length);
      data.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  function drain(out: string[], final: boolean): void {
    // A CR at the very end may be the first half of CRLF: wait for the next chunk.
    const text = final ? pending : pending.replace(/\r$/u, '');
    const held = pending.slice(text.length);
    const lines = text.split(/\r\n|\r|\n/u);
    pending = final ? '' : `${lines.pop() ?? ''}${held}`;
    for (const line of lines) {
      handleLine(line, out);
    }
  }

  return {
    push: (chunk) => {
      const out: string[] = [];
      pending += decoder.decode(chunk, { stream: true });
      drain(out, false);
      return out;
    },
    flush: () => {
      const out: string[] = [];
      pending += decoder.decode();
      drain(out, true);
      endEvent(out);
      return out;
    },
  };
}

async function cancelQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // The stream is already closed or errored; there is nothing left to stop.
  }
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** Yields each SSE `data` payload of a byte stream. Honors `signal` by stopping the read. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const parser = createSseParser();
  const reader = body.getReader();
  function onAbort(): void {
    void cancelQuietly(reader);
  }
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    while (!isAborted(signal)) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- chunks must be read in order
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      yield* parser.push(value);
    }
    if (!isAborted(signal)) {
      yield* parser.flush();
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    // Stops the download when the consumer quits early (a terminal event, an abort).
    await cancelQuietly(reader);
    reader.releaseLock();
  }
}
