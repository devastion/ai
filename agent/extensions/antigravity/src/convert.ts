import {
  collapseSystemMessages,
  getCurrentSystemPrompt,
  getCurrentTools,
  withoutInitialSystemMessage,
} from '@earendil-works/pi-ai';
import type {
  Message,
  Model,
  Api,
  ToolResultMessage,
  TranscriptContext,
  UserMessage,
} from '@earendil-works/pi-ai';

import { convertAssistant, toolId } from './assistant.ts';
import { convertTools } from './schema.ts';
import type { FunctionDeclaration } from './schema.ts';
import type { WireContent, WirePart } from './wire.ts';

export type { WireContent, WirePart } from './wire.ts';

export type ThinkingSetting = { readonly budget: number } | undefined;

export type Envelope = {
  model: string;
  project: string;
  request: {
    contents: WireContent[];
    systemInstruction?: { parts: [{ text: string }] };
    tools?: [{ functionDeclarations: FunctionDeclaration[] }];
    toolConfig?: { functionCallingConfig: { mode: 'AUTO' | 'NONE' } };
    generationConfig: {
      temperature?: number;
      maxOutputTokens?: number;
      thinkingConfig?: { includeThoughts: true; thinkingBudget: number };
    };
  };
};

export type BuildInput = {
  readonly model: Model<Api>;
  /** The id sent on the wire; it can differ from `model.id`. */
  readonly runtimeId: string;
  readonly project: string;
  readonly context: TranscriptContext;
  readonly temperature?: number | undefined;
  readonly maxTokens?: number | undefined;
  readonly thinking?: ThinkingSetting;
  readonly toolChoice?: 'auto' | 'none' | undefined;
};

const GEMINI_ID_MIN_MAJOR = 3;
const GEMINI_VERSION = /gemini(?:-live)?-(?<major>\d+)/u;
const IMAGE_OMITTED = '(image omitted: this model takes no image input)';

export function isClaude(runtimeId: string): boolean {
  return runtimeId.startsWith('claude-');
}

/** Claude, gpt-oss and Gemini 3+ need an explicit id on function calls and responses. */
export function needsToolCallId(runtimeId: string): boolean {
  const major = Number(GEMINI_VERSION.exec(runtimeId.toLowerCase())?.groups?.['major']);
  return isClaude(runtimeId) || runtimeId.startsWith('gpt-oss-') || major >= GEMINI_ID_MIN_MAJOR;
}

function convertUser(message: UserMessage, imageInput: boolean): WireContent | undefined {
  if (typeof message.content === 'string') {
    return message.content === ''
      ? undefined
      : { role: 'user', parts: [{ text: message.content }] };
  }
  const parts: WirePart[] = message.content.map((item) => {
    if (item.type === 'text') {
      return { text: item.text };
    }
    return imageInput
      ? { inlineData: { mimeType: item.mimeType, data: item.data } }
      : { text: IMAGE_OMITTED };
  });
  return parts.length === 0 ? undefined : { role: 'user', parts };
}

function toolResultValue(text: string, hasImages: boolean): string {
  if (text.trim() !== '') {
    return text;
  }
  return hasImages ? '(see attached image)' : '';
}

function convertToolResult(
  message: ToolResultMessage,
  imageInput: boolean,
  ids: boolean,
): WirePart {
  const text = message.content
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n');
  const images = imageInput ? message.content.filter((item) => item.type === 'image') : [];
  const value = toolResultValue(text, images.length > 0);
  return {
    functionResponse: {
      name: message.toolName,
      response: message.isError ? { error: value } : { output: value },
      ...(images.length > 0
        ? {
            parts: images.map((image) => ({
              inlineData: { mimeType: image.mimeType, data: image.data },
            })),
          }
        : {}),
      ...(ids ? { id: toolId(message.toolCallId) } : {}),
    },
  };
}

type Converted =
  | { readonly kind: 'content'; readonly content: WireContent }
  | { readonly kind: 'result'; readonly part: WirePart }
  | { readonly kind: 'skip' };

const SKIP: Converted = { kind: 'skip' };

function asContent(content: WireContent | undefined): Converted {
  return content === undefined ? SKIP : { kind: 'content', content };
}

function convertMessage(message: Message, model: Model<Api>, ids: boolean): Converted {
  const imageInput = model.input.includes('image');
  switch (message.role) {
    case 'user': {
      return asContent(convertUser(message, imageInput));
    }
    case 'assistant': {
      return asContent(convertAssistant(message, model, ids));
    }
    case 'toolResult': {
      return { kind: 'result', part: convertToolResult(message, imageInput, ids) };
    }
    case 'system': {
      return SKIP;
    }
    default: {
      return message satisfies never;
    }
  }
}

/** Cloud Code Assist wants every result of one tool round in a single user turn. */
function addResult(contents: WireContent[], part: WirePart): void {
  const last = contents.at(-1);
  if (last?.role === 'user' && last.parts.some((item) => item.functionResponse !== undefined)) {
    last.parts.push(part);
  } else {
    contents.push({ role: 'user', parts: [part] });
  }
}

/** Converts the transcript to wire contents. */
export function convertContents(
  messages: readonly Message[],
  model: Model<Api>,
  runtimeId: string,
): WireContent[] {
  const ids = needsToolCallId(runtimeId);
  const contents: WireContent[] = [];
  for (const message of messages) {
    const converted = convertMessage(message, model, ids);
    if (converted.kind === 'result') {
      addResult(contents, converted.part);
    } else if (converted.kind === 'content') {
      contents.push(converted.content);
    }
  }
  return contents;
}

function generationConfig(input: BuildInput): Envelope['request']['generationConfig'] {
  return {
    ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
    ...(input.maxTokens === undefined ? {} : { maxOutputTokens: input.maxTokens }),
    ...(input.thinking === undefined
      ? {}
      : { thinkingConfig: { includeThoughts: true, thinkingBudget: input.thinking.budget } }),
  };
}

/** Builds the Cloud Code Assist request envelope. Pure: no I/O. */
export function buildRequest(input: BuildInput): Envelope {
  const { model, runtimeId, context } = input;
  const system = getCurrentSystemPrompt(context.messages);
  const tools = getCurrentTools(context.messages);
  const conversation = withoutInitialSystemMessage(collapseSystemMessages(context).messages);
  const request: Envelope['request'] = {
    contents: convertContents(conversation, model, runtimeId),
    generationConfig: generationConfig(input),
    ...(system === ''
      ? {}
      : { systemInstruction: { parts: [{ text: system }] as [{ text: string }] } }),
    ...(tools.length === 0
      ? {}
      : {
          tools: [{ functionDeclarations: convertTools(tools, isClaude(runtimeId)) }] as [
            { functionDeclarations: FunctionDeclaration[] },
          ],
          toolConfig: {
            functionCallingConfig: {
              mode: input.toolChoice === 'none' ? ('NONE' as const) : ('AUTO' as const),
            },
          },
        }),
  };
  return { model: runtimeId, project: input.project, request };
}
