import { isRecord } from '@devastion/pi-lib';

import type { Summary } from './summary.ts';

export type DiagCapture = {
  readonly summary: Summary;
  /** Parsed request payload, when it was captured and could be read. */
  readonly request: unknown;
};

export type Diagnosis = { readonly miss: boolean; readonly text: string };

const PAIR = 2;
const SYSTEM_KEYS = ['system', 'instructions', 'systemInstruction'] as const;
const TOOLS_KEYS = ['tools'] as const;
const MESSAGE_KEYS = ['messages', 'input', 'contents'] as const;

function promptTokens(usage: Summary['usage']): number {
  return usage.input + usage.cacheRead + usage.cacheWrite;
}

function pickKey(request: Readonly<Record<string, unknown>>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (request[key] !== undefined) {
      return request[key];
    }
  }
  return undefined;
}

/** JSON with every `cache_control` key dropped: moving a cache breakpoint is not a content change. */
function comparable(value: unknown): string {
  return JSON.stringify(value, (key, item: unknown) =>
    key === 'cache_control' ? undefined : item,
  );
}

function sameJson(a: unknown, b: unknown): boolean {
  return comparable(a) === comparable(b);
}

function firstMessageDifference(before: unknown, after: unknown): string | undefined {
  if (!Array.isArray(before) || !Array.isArray(after)) {
    return undefined;
  }
  // Arrays that do not share a start (thread-delta transports) give no location.
  if (before.length === 0 || after.length === 0 || !sameJson(before[0], after[0])) {
    return undefined;
  }
  const shared = Math.min(before.length, after.length);
  for (let index = 1; index < shared; index += 1) {
    if (!sameJson(before[index], after[index])) {
      return `message ${index}`;
    }
  }
  return undefined;
}

/** Names the first part of the prompt that differs between two request payloads. Best effort. */
export function firstDifference(previous: unknown, last: unknown): string | undefined {
  if (!isRecord(previous) || !isRecord(last)) {
    return undefined;
  }
  if (!sameJson(pickKey(previous, SYSTEM_KEYS), pickKey(last, SYSTEM_KEYS))) {
    return 'system prompt';
  }
  if (!sameJson(pickKey(previous, TOOLS_KEYS), pickKey(last, TOOLS_KEYS))) {
    return 'tool list';
  }
  return firstMessageDifference(pickKey(previous, MESSAGE_KEYS), pickKey(last, MESSAGE_KEYS));
}

function isMiss(previous: Summary, last: Summary): boolean {
  return (
    previous.usage.cacheRead > 0 &&
    last.usage.cacheRead === 0 &&
    promptTokens(last.usage) > promptTokens(previous.usage)
  );
}

/** Looks at the last two captures and says whether the prompt cache was lost between them. */
export function diagnose(captures: readonly DiagCapture[]): Diagnosis {
  if (captures.length < PAIR) {
    return { miss: false, text: 'Cache: need at least two captures to compare.' };
  }
  const previous = captures.at(-PAIR);
  const last = captures.at(-1);
  if (previous === undefined || last === undefined) {
    return { miss: false, text: 'Cache: need at least two captures to compare.' };
  }
  if (!isMiss(previous.summary, last.summary)) {
    return { miss: false, text: 'Cache: no miss between the last two captures.' };
  }
  const { summary: before } = previous;
  const { summary: now } = last;
  if (before.provider !== now.provider || before.model !== now.model) {
    return {
      miss: true,
      text: `Cache miss: the provider or model changed (${before.provider}/${before.model} → ${now.provider}/${now.model}).`,
    };
  }
  const base = 'Cache miss: the prompt prefix changed.';
  if (previous.request === undefined || last.request === undefined) {
    return { miss: true, text: base };
  }
  const where = firstDifference(previous.request, last.request);
  return { miss: true, text: where === undefined ? base : `${base} First difference: ${where}.` };
}
