/* oxlint-disable no-param-reassign -- the capture buffer is a mutable accumulator filled on every stream event */
import { isRecord } from '@devastion/pi-lib';

export type BufferLimits = { readonly maxEvents: number; readonly maxBytes: number };

/** The events of one assistant message, each stored once as its finished JSONL line. */
export type CaptureBuffer = {
  readonly limits: BufferLimits;
  /** Clock value (ms) of the request start, or of the first event when none was announced. */
  readonly startedAt: number;
  /** JSON of the request payload, when request capture is on. */
  readonly request: string | undefined;
  readonly lines: string[];
  /** Exact number of events seen, also past the caps. */
  count: number;
  bytes: number;
  truncated: boolean;
  firstEventMs: number | undefined;
  firstContentMs: number | undefined;
};

export function createBuffer(
  startedAt: number,
  limits: BufferLimits,
  request?: string,
): CaptureBuffer {
  return {
    limits,
    startedAt,
    request,
    lines: [],
    count: 0,
    bytes: 0,
    truncated: false,
    firstEventMs: undefined,
    firstContentMs: undefined,
  };
}

function nonEmpty(value: unknown): boolean {
  return value !== undefined && value !== '' && value !== null;
}

function firstOf(value: unknown): unknown {
  return Array.isArray(value) ? (value as unknown[])[0] : undefined;
}

function isChoiceDelta(delta: Readonly<Record<string, unknown>>): boolean {
  return (
    nonEmpty(delta['content']) ||
    nonEmpty(delta['tool_calls']) ||
    nonEmpty(delta['reasoning_content'])
  );
}

/**
 * Whether a raw provider event carries the first content or tool-call delta. Best effort over the
 * shapes of the common APIs: Anthropic and OpenAI Responses (`type` with `delta`), OpenAI
 * Completions (`choices[0].delta`) and Google (`candidates[0].content.parts`).
 */
export function isContentEvent(data: unknown): boolean {
  if (!isRecord(data)) {
    return false;
  }
  const choice = firstOf(data['choices']);
  if (isRecord(choice) && isRecord(choice['delta'])) {
    return isChoiceDelta(choice['delta']);
  }
  const candidate = firstOf(data['candidates']);
  if (isRecord(candidate) && isRecord(candidate['content'])) {
    const { parts } = candidate['content'];
    return Array.isArray(parts) && parts.length > 0;
  }
  const { type } = data;
  // Anthropic `message_delta` carries the stop reason and usage, not content.
  return typeof type === 'string' && type.includes('delta') && type !== 'message_delta';
}

function lineOf(ms: number, data: unknown): string {
  try {
    return JSON.stringify({ ms, data });
  } catch {
    return JSON.stringify({ ms, data: '[unserializable event]' });
  }
}

/** Adds one event. Past a cap nothing more is stored, but the count stays exact. */
export function pushEvent(buffer: CaptureBuffer, data: unknown, now: number): void {
  const ms = Math.max(0, now - buffer.startedAt);
  buffer.count += 1;
  buffer.firstEventMs ??= ms;
  if (buffer.firstContentMs === undefined && isContentEvent(data)) {
    buffer.firstContentMs = ms;
  }
  if (buffer.truncated) {
    return;
  }
  const line = lineOf(ms, data);
  // The newline that ends the line counts too.
  const size = Buffer.byteLength(line) + 1;
  if (
    buffer.lines.length >= buffer.limits.maxEvents ||
    buffer.bytes + size > buffer.limits.maxBytes
  ) {
    buffer.truncated = true;
    return;
  }
  buffer.lines.push(line);
  buffer.bytes += size;
}
