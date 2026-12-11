import { arr, isJsonObject, str } from '@devastion/harness';
import type { Json, JsonObject } from '@devastion/harness';

export interface ToolCallRecord {
  id: string;
  name: string;
  args: JsonObject;
  resultText: string;
  isError: boolean;
}

export interface Transcript {
  toolCalls: Array<ToolCallRecord>;
  finalText: string;
  providerError?: string;
  turns: number;
  usage: { input: number; output: number; totalTokens: number; cost: number };
}

function num(value: Json | undefined): number {
  return typeof value === 'number' ? value : 0;
}

function contentText(content: Json | undefined): string {
  if (typeof content === 'string') {
    return content;
  }
  return arr(content)
    .map((part) =>
      isJsonObject(part) && part.type === 'text' ? (str(part.text) ?? '') : '',
    )
    .join('');
}

export function readTranscript(events: ReadonlyArray<JsonObject>): Transcript {
  const calls = new Map<string, ToolCallRecord>();
  const usage = { input: 0, output: 0, totalTokens: 0, cost: 0 };
  let finalText = '';
  let providerError: string | undefined;
  let turns = 0;
  for (const event of events) {
    if (event.type === 'tool_execution_start') {
      const id = str(event.toolCallId) ?? '';
      calls.set(id, {
        id,
        name: str(event.toolName) ?? '',
        args: isJsonObject(event.args) ? event.args : {},
        resultText: '',
        isError: false,
      });
    } else if (event.type === 'tool_execution_end') {
      const call = calls.get(str(event.toolCallId) ?? '');
      if (call) {
        call.resultText = isJsonObject(event.result)
          ? contentText(event.result.content)
          : '';
        call.isError = event.isError === true;
      }
    } else if (
      event.type === 'message_end' &&
      isJsonObject(event.message) &&
      event.message.role === 'assistant'
    ) {
      turns += 1;
      finalText = contentText(event.message.content);
      providerError =
        event.message.stopReason === 'error'
          ? (str(event.message.errorMessage) ??
            'the provider returned an error')
          : undefined;
      const u = event.message.usage;
      if (isJsonObject(u)) {
        usage.input += num(u.input);
        usage.output += num(u.output);
        usage.totalTokens += num(u.totalTokens);
        usage.cost += isJsonObject(u.cost) ? num(u.cost.total) : 0;
      }
    }
  }
  return {
    toolCalls: [...calls.values()],
    finalText,
    ...(providerError !== undefined && { providerError }),
    turns,
    usage,
  };
}
