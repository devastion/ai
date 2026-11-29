/* oxlint-disable unicorn/no-null -- the summary entry is JSON: absent numbers and files are null */
import { isRecord } from '@devastion/pi-lib';
import type { AssistantMessage } from '@earendil-works/pi-ai';

import type { CaptureBuffer } from './buffer.ts';

export const CAPTURE_ENTRY = 'debug-provider:capture';
export const STATE_ENTRY = 'debug-provider:state';

export type Summary = {
  readonly n: number;
  readonly provider: string;
  readonly api: string;
  readonly model: string;
  readonly events: number;
  readonly truncated: boolean;
  readonly ttftMs: number | null;
  readonly durationMs: number;
  readonly outputTokensPerSec: number | null;
  readonly usage: {
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly cost: number;
  };
  readonly cacheHitRate: number | null;
  readonly stopReason: string;
  /** Tool names only, never arguments. */
  readonly toolCalls: readonly string[];
  readonly error: string | null;
  readonly file: string | null;
  readonly requestFile: string | null;
};

export type SummaryInput = {
  readonly n: number;
  readonly message: AssistantMessage;
  readonly buffer: CaptureBuffer;
  readonly endedAt: number;
};

const MS_PER_SECOND = 1000;
const PERCENT = 100;

export function cacheHitRate(usage: Summary['usage']): number | null {
  const total = usage.input + usage.cacheRead + usage.cacheWrite;
  return total > 0 ? usage.cacheRead / total : null;
}

/** Builds the summary of one capture. File paths are filled in after the write. */
export function buildSummary(input: SummaryInput): Summary {
  const { n, message, buffer, endedAt } = input;
  const durationMs = Math.max(0, endedAt - buffer.startedAt);
  const ttftMs = buffer.firstContentMs ?? buffer.firstEventMs ?? null;
  const usage = {
    input: message.usage.input,
    output: message.usage.output,
    cacheRead: message.usage.cacheRead,
    cacheWrite: message.usage.cacheWrite,
    cost: message.usage.cost.total,
  };
  const generationMs = ttftMs === null ? 0 : durationMs - ttftMs;
  return {
    n,
    provider: message.provider,
    api: message.api,
    model: message.model,
    events: buffer.count,
    truncated: buffer.truncated,
    ttftMs,
    durationMs,
    outputTokensPerSec: generationMs > 0 ? (usage.output * MS_PER_SECOND) / generationMs : null,
    usage,
    cacheHitRate: cacheHitRate(usage),
    stopReason: message.stopReason,
    toolCalls: message.content.flatMap((part) => (part.type === 'toolCall' ? [part.name] : [])),
    error: message.errorMessage ?? null,
    file: null,
    requestFile: null,
  };
}

const USAGE_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite', 'cost'] as const;
const NUMBER_KEYS = ['n', 'events', 'durationMs'] as const;
const STRING_KEYS = ['provider', 'api', 'model', 'stopReason'] as const;
const NULLABLE_NUMBER_KEYS = ['ttftMs', 'outputTokensPerSec', 'cacheHitRate'] as const;
const NULLABLE_STRING_KEYS = ['error', 'file', 'requestFile'] as const;

function isStringList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isUsage(value: unknown): boolean {
  return isRecord(value) && USAGE_KEYS.every((key) => typeof value[key] === 'number');
}

function isStringOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

/** Reads a summary back from entry data; undefined when it does not look like one. */
export function readSummary(value: unknown): Summary | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const ok =
    NUMBER_KEYS.every((key) => typeof value[key] === 'number') &&
    STRING_KEYS.every((key) => typeof value[key] === 'string') &&
    NULLABLE_NUMBER_KEYS.every((key) => isNumberOrNull(value[key])) &&
    NULLABLE_STRING_KEYS.every((key) => isStringOrNull(value[key])) &&
    isStringList(value['toolCalls']) &&
    isUsage(value['usage']);
  // SAFETY: the entry was written by `buildSummary`; the checks above guard the fields used.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  return ok ? (value as unknown as Summary) : undefined;
}

export function percent(rate: number | null): string {
  return rate === null ? 'n/a' : `${Math.round(rate * PERCENT)}%`;
}

export function formatMs(ms: number | null): string {
  if (ms === null) {
    return 'n/a';
  }
  return ms >= MS_PER_SECOND ? `${(ms / MS_PER_SECOND).toFixed(1)}s` : `${Math.round(ms)}ms`;
}
