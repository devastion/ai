import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import { SYSTEM_PROMPT } from './thread.ts';
import type { Message } from './thread.ts';

export type Model = NonNullable<ExtensionCommandContext['model']>;
export type AssistantMessage = Extract<Message, { role: 'assistant' }>;

type StreamModel = Parameters<
  ExtensionCommandContext['modelRegistry']['streamSimple']
>[0];

export async function streamAnswer<TModel extends StreamModel>(
  ctx: Pick<ExtensionCommandContext, 'modelRegistry'>,
  model: TModel,
  messages: Array<Message>,
  onDelta: (delta: string) => void,
  signal: AbortSignal | undefined,
): Promise<AssistantMessage> {
  const stream = ctx.modelRegistry.streamSimple(
    model,
    { systemPrompt: SYSTEM_PROMPT, messages },
    { signal },
  );
  for await (const event of stream) {
    if (event.type === 'text_delta') {
      onDelta(event.delta);
    }
  }
  return stream.result();
}
