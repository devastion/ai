/* oxlint-disable max-statements, complexity -- reduce is one switch over pi's record types */
// Pure: folds `pi --mode json` records into a run summary. No imports, no I/O.
//
// Shapes come from the pi docs (json.md) and pi-ai message types. The test
// fixtures are synthetic until a real pi 1.7.0 run is captured (spec §8);
// every field read here is optional-checked so an unexpected shape degrades
// to "missing" instead of crashing.

export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
};

export type PiToolCall = {
  id?: string;
  type: 'function';
  function: { name: string; arguments: string };
  parsedArguments?: unknown;
};

export type EventState = {
  records: number;
  toolCalls: PiToolCall[];
  /** Usage of every finished assistant message, summed. */
  finishedUsage: Usage;
  /** Latest streaming usage of the assistant message still in flight. */
  pendingUsage?: Usage | undefined;
  lastAssistantText?: string | undefined;
  sawAssistantMessage: boolean;
  error?: string | undefined;
  settled: boolean;
};

export const ZERO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };

export function initialState(): EventState {
  return {
    records: 0,
    toolCalls: [],
    finishedUsage: ZERO_USAGE,
    sawAssistantMessage: false,
    settled: false,
  };
}

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const MAX_ERROR_JSON_CHARS = 500;

export function parseUsage(value: unknown): Usage | undefined {
  if (!isObj(value)) {
    return undefined;
  }
  const cost = isObj(value['cost']) ? num(value['cost']['total']) : num(value['cost']);
  return {
    input: num(value['input']),
    output: num(value['output']),
    cacheRead: num(value['cacheRead']),
    cacheWrite: num(value['cacheWrite']),
    cost,
  };
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cost: a.cost + b.cost,
  };
}

/**
 * Total usage for the run.
 *
 * Decision for the spec §4.4 VERIFY: the docs call `message_update.usage`
 * "cumulative", but a run has one assistant message per LLM call, each with
 * its own usage. Summing finished assistant messages is correct either way;
 * the in-flight message's streaming usage is added so an errored or aborted
 * final call is still counted.
 */
export function totalUsage(state: EventState): Usage {
  return state.pendingUsage
    ? addUsage(state.finishedUsage, state.pendingUsage)
    : state.finishedUsage;
}

/** Concatenated text parts; thinking and tool-call parts are skipped. */
export function messageText(message: Obj): string {
  const { content } = message;
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .flatMap((part: unknown) =>
      isObj(part) && part['type'] === 'text' && typeof part['text'] === 'string'
        ? [part['text']]
        : [],
    )
    .join('');
}

function describeError(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (isObj(value)) {
    if (typeof value['errorMessage'] === 'string') {
      return value['errorMessage'];
    }
    if (typeof value['message'] === 'string') {
      return value['message'];
    }
  }
  const json = JSON.stringify(value);
  // oxlint-disable-next-line typescript/no-unnecessary-condition -- JSON.stringify returns undefined for undefined, though its lib type says string
  return json === undefined ? 'unknown error' : json.slice(0, MAX_ERROR_JSON_CHARS);
}

/** Keeps the first error unless `override` (a final verdict such as exhausted retries). */
function withError(state: EventState, message: string, override = false): EventState {
  if (state.error !== undefined && !override) {
    return state;
  }
  return { ...state, error: message };
}

export function reduce(state: EventState, record: unknown): EventState {
  const next: EventState = { ...state, records: state.records + 1 };
  if (!isObj(record)) {
    return withError(next, 'PiProvider: stdout record is not a JSON object');
  }

  if (state.records === 0) {
    return record['type'] === 'session' ? next : withError(next, 'PiProvider: no session header');
  }

  switch (record['type']) {
    case 'tool_execution_start': {
      const { args } = record;
      next.toolCalls = [
        ...state.toolCalls,
        {
          ...(typeof record['toolCallId'] === 'string' ? { id: record['toolCallId'] } : {}),
          type: 'function',
          function: {
            name: typeof record['toolName'] === 'string' ? record['toolName'] : 'unknown',
            arguments: JSON.stringify(args ?? {}),
          },
          parsedArguments: args ?? {},
        },
      ];
      return next;
    }
    case 'message_update': {
      const usage = parseUsage(record['usage']);
      if (usage) {
        next.pendingUsage = usage;
      }
      const event = record['assistantMessageEvent'];
      if (isObj(event) && event['type'] === 'error') {
        const reason = typeof event['reason'] === 'string' ? `${event['reason']}: ` : '';
        return withError(next, `PiProvider: pi reported ${reason}${describeError(event['error'])}`);
      }
      return next;
    }
    case 'message_end': {
      const { message } = record;
      if (!isObj(message) || message['role'] !== 'assistant') {
        return next;
      }
      next.sawAssistantMessage = true;
      next.lastAssistantText = messageText(message);
      // VERIFY (spec §4.3): message_end carries the final usage. If it doesn't,
      // fall back to the last streaming usage for this message.
      const usage = parseUsage(message['usage']) ?? state.pendingUsage;
      if (usage) {
        next.finishedUsage = addUsage(state.finishedUsage, usage);
      }
      next.pendingUsage = undefined;
      if (message['stopReason'] === 'error' && typeof message['errorMessage'] === 'string') {
        return withError(next, `PiProvider: pi reported error: ${message['errorMessage']}`);
      }
      return next;
    }
    case 'auto_retry_start': {
      // A retry supersedes the error that triggered it.
      next.error = undefined;
      return next;
    }
    case 'auto_retry_end': {
      if (record['success'] === false) {
        return withError(
          next,
          `PiProvider: retries exhausted: ${describeError(record['finalError'])}`,
          true,
        );
      }
      next.error = undefined;
      return next;
    }
    case 'agent_settled': {
      next.settled = true;
      return record['aborted'] === true ? withError(next, 'PiProvider: pi run aborted') : next;
    }
    default: {
      return next;
    }
  }
}
