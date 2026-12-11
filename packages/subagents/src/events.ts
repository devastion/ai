// The two events of a child's JSON-mode stdout this extension reads: a tool starting (for the progress display) and a
// finished assistant message (the result, usage and how the run stopped). Every other event is ignored.
import { Type } from 'typebox';
import type { Static } from 'typebox';
import { Value } from 'typebox/value';

const toolStart = Type.Object({
  type: Type.Literal('tool_execution_start'),
  toolName: Type.String(),
  args: Type.Optional(Type.Unknown()),
});

const assistantMessageEnd = Type.Object({
  type: Type.Literal('message_end'),
  message: Type.Object({
    role: Type.Literal('assistant'),
    content: Type.Array(
      Type.Object({ type: Type.String(), text: Type.Optional(Type.String()) }),
    ),
    model: Type.Optional(Type.String()),
    stopReason: Type.Optional(Type.String()),
    errorMessage: Type.Optional(Type.String()),
    usage: Type.Optional(
      Type.Object({
        input: Type.Optional(Type.Number()),
        output: Type.Optional(Type.Number()),
        cacheRead: Type.Optional(Type.Number()),
        cacheWrite: Type.Optional(Type.Number()),
        cost: Type.Optional(
          Type.Object({ total: Type.Optional(Type.Number()) }),
        ),
      }),
    ),
  }),
});

export type ToolStartEvent = Static<typeof toolStart>;
export type AssistantMessageEndEvent = Static<typeof assistantMessageEnd>;
export type ChildEvent = ToolStartEvent | AssistantMessageEndEvent;

/** The event on one stdout line; undefined for an empty line, a stray log line or an event not read here. */
export function parseChildEvent(line: string): ChildEvent | undefined {
  if (line.trim() === '') {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (Value.Check(toolStart, value)) {
    return value;
  }
  return Value.Check(assistantMessageEnd, value) ? value : undefined;
}

interface LineReader {
  push(chunk: string): void;
  flush(): void;
}

/** Splits a stream into lines: `push` takes chunks, `flush` the last unfinished line. */
export function lineReader(onLine: (line: string) => void): LineReader {
  let buffered = '';
  return {
    push(chunk) {
      const lines = (buffered + chunk).split('\n');
      buffered = lines.pop() ?? '';
      lines.forEach((line) => {
        onLine(line);
      });
    },
    flush() {
      onLine(buffered);
      buffered = '';
    },
  };
}
