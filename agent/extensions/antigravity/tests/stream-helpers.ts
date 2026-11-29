import type { AssistantMessage, AssistantMessageEvent, Context } from '@earendil-works/pi-ai';

import { createHarness } from './fake-pi.ts';

export const CONTEXT: Context = { messages: [{ role: 'user', content: 'hi', timestamp: 0 }] };

export async function loggedIn(): Promise<Awaited<ReturnType<typeof createHarness>>> {
  const h = await createHarness();
  await h.seed();
  return h;
}

export async function collect(
  h: Awaited<ReturnType<typeof loggedIn>>,
  context: Context = CONTEXT,
  options: Parameters<typeof h.models.streamSimple>[2] = {},
): Promise<{ events: AssistantMessageEvent[]; message: AssistantMessage }> {
  const stream = h.models.streamSimple(h.model(), context, options);
  const events: AssistantMessageEvent[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return { events, message: await stream.result() };
}
