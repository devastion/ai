import { isRecord } from '@devastion/pi-lib';

import type { ToolName } from './config.ts';
import { stripMarkerBlocks } from './markers.ts';

export type Tone = 'success' | 'error' | 'muted';
export type Summary = { readonly text: string; readonly tone: Tone };

export type ResultLike = {
  readonly content?: unknown;
  readonly details?: unknown;
};

/** The text parts of a tool result, joined. Other parts (images) give nothing. */
export function resultText(result: ResultLike): string {
  if (!Array.isArray(result.content)) {
    return '';
  }
  return result.content
    .map((part: unknown) =>
      isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string'
        ? part['text']
        : '',
    )
    .join('\n');
}

function hasImage(result: ResultLike): boolean {
  return (
    Array.isArray(result.content) &&
    result.content.some((part: unknown) => isRecord(part) && part['type'] === 'image')
  );
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function countLines(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/u, '').split('\n').length;
}

/** Output lines without marker blocks and without the trailing `[…]` notices the tools append. */
function bodyLines(text: string): string[] {
  const body = stripMarkerBlocks(text).replace(/\n\n\[[^\n]*\]$/u, '');
  return body === '' ? [] : body.replace(/\n$/u, '').split('\n');
}

/** pi's bash tool ends a failed result with `Command exited with code N` (core/tools/bash.js). */
const EXIT_CODE = /Command exited with code (?<code>\d+)\s*$/u;

function bashSummary(text: string, isError: boolean): Summary {
  if (!isError) {
    return { text: 'exit 0', tone: 'success' };
  }
  const code = EXIT_CODE.exec(text)?.groups?.['code'];
  return { text: code === undefined ? 'error' : `exit ${code}`, tone: 'error' };
}

function readSummary(result: ResultLike, text: string): Summary {
  if (hasImage(result)) {
    return { text: 'image', tone: 'success' };
  }
  const truncation = isRecord(result.details) ? result.details['truncation'] : undefined;
  const truncated = isRecord(truncation) && truncation['truncated'] === true;
  const shown =
    truncated && typeof truncation['outputLines'] === 'number'
      ? truncation['outputLines']
      : bodyLines(text).length;
  return { text: `${plural(shown, 'line')}${truncated ? ' (truncated)' : ''}`, tone: 'success' };
}

/** `+N −M` from the display diff the edit tool puts in `details.diff`. */
export function diffCounts(details: unknown): { added: number; removed: number } | undefined {
  const diff = isRecord(details) ? details['diff'] : undefined;
  if (typeof diff !== 'string') {
    return undefined;
  }
  const lines = diff.split('\n');
  return {
    added: lines.filter((line) => line.startsWith('+')).length,
    removed: lines.filter((line) => line.startsWith('-')).length,
  };
}

function editSummary(result: ResultLike): Summary {
  const counts = diffCounts(result.details);
  return {
    text: counts === undefined ? 'edited' : `+${String(counts.added)} −${String(counts.removed)}`,
    tone: 'success',
  };
}

function writeSummary(args: unknown): Summary {
  const content = isRecord(args) ? args['content'] : undefined;
  return {
    text: typeof content === 'string' ? `wrote ${plural(countLines(content), 'line')}` : 'wrote',
    tone: 'success',
  };
}

const GREP_MATCH = /^(?<file>.+?):\d+: /u;

function grepSummary(text: string): Summary {
  if (text.trim() === 'No matches found') {
    return { text: '0 matches', tone: 'muted' };
  }
  const files = new Set<string>();
  let matches = 0;
  for (const line of bodyLines(text)) {
    const file = GREP_MATCH.exec(line)?.groups?.['file'];
    if (file !== undefined) {
      matches += 1;
      files.add(file);
    }
  }
  return {
    text: `${plural(matches, 'match', 'matches')} in ${plural(files.size, 'file')}`,
    tone: 'success',
  };
}

function listSummary(text: string, empty: string, noun: [string, string]): Summary {
  const count = text.trim() === empty ? 0 : bodyLines(text).length;
  return { text: plural(count, noun[0], noun[1]), tone: count === 0 ? 'muted' : 'success' };
}

function summariseOk(tool: ToolName, result: ResultLike, args: unknown, text: string): Summary {
  switch (tool) {
    case 'bash': {
      return bashSummary(text, false);
    }
    case 'read': {
      return readSummary(result, text);
    }
    case 'edit': {
      return editSummary(result);
    }
    case 'write': {
      return writeSummary(args);
    }
    case 'grep': {
      return grepSummary(text);
    }
    case 'find': {
      return listSummary(text, 'No files found matching pattern', ['path', 'paths']);
    }
    case 'ls': {
      return listSummary(text, '(empty directory)', ['entry', 'entries']);
    }
    default: {
      return tool satisfies never;
    }
  }
}

/** One short line describing a finished result. Never throws on odd input. */
export function summarise(
  tool: ToolName,
  result: ResultLike,
  args: unknown,
  isError: boolean,
): Summary {
  const text = resultText(result);
  if (!isError) {
    return summariseOk(tool, result, args, text);
  }
  if (tool === 'bash') {
    return bashSummary(text, true);
  }
  return { text: text.split('\n').find((line) => line.trim() !== '') ?? 'error', tone: 'error' };
}
