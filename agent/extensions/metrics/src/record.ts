import { basename, dirname } from 'node:path';

import { isRecord } from '@devastion/pi-lib';

/** Maps pi events to metrics records and sanitises them (metrics spec §3, §4). Pure. */

export type Meta = { readonly t: string; readonly session: string; readonly project: string };

export type MetricsRecord = {
  readonly v: 1;
  readonly t: string;
  readonly session: string;
  readonly project: string;
  readonly type: string;
  readonly [field: string]: unknown;
};

export const MAX_VALUE_LENGTH = 100;
const SUBCOMMAND_TOOLS = new Set(['git', 'npm', 'uv', 'gh']);
const SUBCOMMAND_PATTERN = /^[a-z][\w-]{0,29}$/u;
const CMD_PATTERN = /^[\w.+-]{1,50}$/u;
const ASSIGNMENT = /^[A-Za-z_]\w*=/u;
const MAX_LEADING_ASSIGNMENTS = 20;
const WORDS_AFTER = 2;
const RESULT_BLOCK = /<result\b[^>]*>(?<body>[\s\S]*?)<\/result>/u;
const STATUS = /<status>\s*(?<status>[a-z-]{1,20})\s*<\/status>/u;

function make(meta: Meta, type: string, fields: Record<string, unknown>): MetricsRecord {
  return { v: 1, t: meta.t, session: meta.session, project: meta.project, type, ...fields };
}

function cut(value: string): string {
  return value.length > MAX_VALUE_LENGTH ? value.slice(0, MAX_VALUE_LENGTH) : value;
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** The text parts of a tool result, joined. Used for sizes and the `<result>` block only. */
function resultTexts(result: unknown): string[] {
  const content = isRecord(result) ? result['content'] : undefined;
  if (!Array.isArray(content)) {
    return [];
  }
  const texts: string[] = [];
  for (const part of content as unknown[]) {
    if (isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string') {
      texts.push(part['text']);
    }
  }
  return texts;
}

type Token = { readonly text: string; readonly quoted: boolean };

const WORD = /(?:[^\s'"\\]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+/gu;
const QUOTED_PART = /'[^']*'|"(?:[^"\\]|\\.)*"|\\./gu;
const ESCAPE = /\\(?<char>.)/gu;

function unquotePart(part: string): string {
  switch (part.charAt(0)) {
    case "'": {
      return part.slice(1, -1);
    }
    case '"': {
      return part.slice(1, -1).replaceAll(ESCAPE, '$<char>');
    }
    default: {
      return part.slice(1);
    }
  }
}

function unquote(raw: string): Token {
  const text = raw.replaceAll(QUOTED_PART, (part) => unquotePart(part));
  return { text, quoted: text !== raw };
}

/** Splits the first words of a command, respecting quotes and backslashes. */
function tokenize(command: string, limit: number): Token[] {
  const raws = command.match(WORD) ?? [];
  return raws.slice(0, limit).map((raw) => unquote(raw));
}

function subOf(token: Token | undefined): string | undefined {
  return token !== undefined && !token.quoted && SUBCOMMAND_PATTERN.test(token.text)
    ? token.text
    : undefined;
}

/**
 * First word of a shell command, and the second for git/npm/uv/gh. Nothing else is kept.
 * A word that is quoted or not a plain program name is stored as `other`.
 */
export function bashParts(
  command: string,
  withSubcommand: boolean,
): { cmd: string; sub?: string } | undefined {
  // Leading `VAR=value` words can hold secrets (also quoted, with spaces): skip them.
  const tokens = tokenize(command, MAX_LEADING_ASSIGNMENTS + WORDS_AFTER);
  const index = tokens.findIndex((token) => !ASSIGNMENT.test(token.text));
  if (index === -1) {
    return undefined;
  }
  const first = tokens[index];
  if (first === undefined) {
    return undefined;
  }
  const name = basename(first.text);
  if (first.quoted || !CMD_PATTERN.test(name)) {
    return { cmd: 'other' };
  }
  const sub = withSubcommand && SUBCOMMAND_TOOLS.has(name) ? subOf(tokens[index + 1]) : undefined;
  return sub === undefined ? { cmd: name } : { cmd: name, sub };
}

export type ToolEnd = {
  readonly toolName: string;
  readonly args: unknown;
  readonly result: unknown;
  readonly isError: boolean;
  readonly durationMs?: number | undefined;
};

export function toolRecord(
  meta: Meta,
  end: ToolEnd,
  options: { recordBashSubcommand: boolean },
): MetricsRecord {
  const bytes = resultTexts(end.result).reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  const fields: Record<string, unknown> = {
    tool: end.toolName,
    durationMs: finiteNumber(end.durationMs),
    isError: end.isError,
    outputBytes: bytes,
  };
  if (end.toolName === 'bash' && isRecord(end.args) && typeof end.args['command'] === 'string') {
    Object.assign(fields, bashParts(end.args['command'], options.recordBashSubcommand));
  }
  return make(meta, 'tool', fields);
}

export function skillRecord(meta: Meta, end: ToolEnd): MetricsRecord | undefined {
  if (end.toolName !== 'read' || end.isError || !isRecord(end.args)) {
    return undefined;
  }
  const { path } = end.args;
  if (typeof path !== 'string' || !path.endsWith('/SKILL.md')) {
    return undefined;
  }
  const skill = basename(dirname(path));
  return skill === '' || skill === '.' ? undefined : make(meta, 'skill', { skill: cut(skill) });
}

/** The `status` of a `<result>` block in a subagent reply, when there is one. */
export function resultStatus(texts: readonly string[]): string | undefined {
  for (const text of texts) {
    const block = RESULT_BLOCK.exec(text);
    const status = STATUS.exec(block?.groups?.['body'] ?? '');
    const found = status?.groups?.['status'];
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/**
 * A `subagents:completed` / `subagents:failed` payload as a `subagent` record (metrics spec §3).
 * Payload `{ id, type, status, durationMs, result, ... }` checked against opensec-pi-subagents
 * 0.20.13 (`buildEventData` in dist-bun/core.cjs). Foreground and background runs both emit it.
 * `status` is the `<result>` block status of the reply when there is one (VERIFY: no subagent
 * in this repo is known to emit one for the harness agents), else pi-subagents' own status.
 */
export function subagentEventRecord(meta: Meta, payload: unknown): MetricsRecord | undefined {
  if (!isRecord(payload) || typeof payload['type'] !== 'string') {
    return undefined;
  }
  const { result, status: rawStatus } = payload;
  const status =
    resultStatus(typeof result === 'string' ? [result] : []) ??
    (typeof rawStatus === 'string' ? cut(rawStatus) : undefined);
  return make(meta, 'subagent', {
    agent: cut(payload['type']),
    durationMs: finiteNumber(payload['durationMs']),
    ...(status === undefined ? {} : { status }),
  });
}

function identity(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? cut(value) : 'unknown';
}

/** metrics spec §3: usage fields checked against pi-ai 1.7.0 `Usage` (`cost.total`). */
export function usageRecord(meta: Meta, message: unknown): MetricsRecord | undefined {
  if (!isRecord(message) || message['role'] !== 'assistant' || !isRecord(message['usage'])) {
    return undefined;
  }
  const { usage } = message;
  const rawCost = isRecord(usage['cost']) ? usage['cost']['total'] : undefined;
  const costReported = typeof rawCost === 'number' && Number.isFinite(rawCost) && rawCost >= 0;
  const cost = costReported ? rawCost : 0;
  return make(meta, 'usage', {
    provider: identity(message['provider']),
    model: identity(message['model']),
    input: finiteNumber(usage['input']),
    output: finiteNumber(usage['output']),
    cacheRead: finiteNumber(usage['cacheRead']),
    cacheWrite: finiteNumber(usage['cacheWrite']),
    cost,
    costReported,
  });
}

export function compactionRecord(meta: Meta, reason: string, ok: boolean): MetricsRecord {
  return make(meta, 'compaction', { reason: cut(reason), ok });
}

export function runRecord(
  meta: Meta,
  run: {
    durationMs: number;
    turns: number;
    aborted: boolean;
    model: string | undefined;
    toolCalls: number;
  },
): MetricsRecord {
  return make(meta, 'run', { ...run, model: run.model ?? 'unknown' });
}

/** A `metrics/event/v1` payload as an `ext` record; undefined when malformed (metrics spec §4). */
export function extRecord(meta: Meta, payload: unknown): MetricsRecord | undefined {
  if (
    !isRecord(payload) ||
    typeof payload['ext'] !== 'string' ||
    typeof payload['name'] !== 'string'
  ) {
    return undefined;
  }
  const data: Record<string, string | number | boolean> = {};
  const raw = payload['data'];
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string') {
        data[cut(key)] = cut(value);
      } else if (
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))
      ) {
        data[cut(key)] = value;
      }
    }
  }
  return make(meta, 'ext', { ext: cut(payload['ext']), name: cut(payload['name']), data });
}
