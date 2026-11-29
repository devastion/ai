import type { Api, AssistantMessage, Model } from '@earendil-works/pi-ai';

import type { WireContent, WirePart } from './wire.ts';

const TOOL_ID_MAX = 64;
const BASE64_BLOCK = 4;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/u;

function isValidSignature(value: string | undefined): value is string {
  return value !== undefined && value.length % BASE64_BLOCK === 0 && BASE64_PATTERN.test(value);
}

/** Signatures are opaque to other models: keep them only for the same provider and model id. */
function keptSignature(sameModel: boolean, value: string | undefined): string | undefined {
  return sameModel && isValidSignature(value) ? value : undefined;
}

export function toolId(id: string): string {
  return id.replaceAll(/[^a-zA-Z0-9_-]/gu, '_').slice(0, TOOL_ID_MAX);
}

function withSignature(part: WirePart, signature: string | undefined): WirePart {
  return signature === undefined ? part : { ...part, thoughtSignature: signature };
}

export type AssistantEnv = { readonly sameModel: boolean; readonly ids: boolean };
type AssistantBlock = AssistantMessage['content'][number];

function textPart(
  block: Extract<AssistantBlock, { type: 'text' }>,
  env: AssistantEnv,
): WirePart | undefined {
  const signature = keptSignature(env.sameModel, block.textSignature);
  return block.text.trim() === '' && signature === undefined
    ? undefined
    : withSignature({ text: block.text }, signature);
}

function thinkingPart(
  block: Extract<AssistantBlock, { type: 'thinking' }>,
  env: AssistantEnv,
): WirePart | undefined {
  const signature = keptSignature(env.sameModel, block.thinkingSignature);
  if (block.thinking.trim() === '' && signature === undefined) {
    return undefined;
  }
  // Without a valid signature the reasoning text can only be replayed as plain text.
  return signature === undefined
    ? { text: block.thinking }
    : { text: block.thinking, thought: true, thoughtSignature: signature };
}

function toolCallPart(
  block: Extract<AssistantBlock, { type: 'toolCall' }>,
  env: AssistantEnv,
): WirePart {
  return withSignature(
    {
      functionCall: {
        name: block.name,
        args: block.arguments,
        ...(env.ids ? { id: toolId(block.id) } : {}),
      },
    },
    keptSignature(env.sameModel, block.thoughtSignature),
  );
}

function assistantPart(block: AssistantBlock, env: AssistantEnv): WirePart | undefined {
  switch (block.type) {
    case 'text': {
      return textPart(block, env);
    }
    case 'thinking': {
      return thinkingPart(block, env);
    }
    case 'toolCall': {
      return toolCallPart(block, env);
    }
    default: {
      return block satisfies never;
    }
  }
}

export function convertAssistant(
  message: AssistantMessage,
  model: Model<Api>,
  ids: boolean,
): WireContent | undefined {
  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    return undefined;
  }
  const env: AssistantEnv = {
    sameModel: message.provider === model.provider && message.model === model.id,
    ids,
  };
  const parts = message.content
    .map((block) => assistantPart(block, env))
    .filter((part): part is WirePart => part !== undefined);
  return parts.length === 0 ? undefined : { role: 'model', parts };
}
