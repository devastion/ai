export const subagentStarted = 'harness:subagent:started';
export const subagentFinished = 'harness:subagent:finished';
export const subagentDrain = 'harness:subagent:drain';

export type SubagentOutcome = 'ok' | 'error' | 'cancelled';
export interface DispatchStart {
  id: string;
  name: string;
  toolCallId?: string;
  carrier: Record<string, unknown>;
}
export interface DispatchEnd {
  id: string;
  outcome: SubagentOutcome;
  usage?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    totalTokens: number;
    cost: { total: number; totalFromProvider: boolean };
  };
}

// Pi awaits shutdown hooks in registration order, but its event bus does not
// await listeners. Collect the runner's promise synchronously before teardown.
export async function drainSubagents(events: {
  emit(name: string, data: unknown): void;
}) {
  const drains: Array<Promise<void>> = [];
  events.emit(subagentDrain, (done: Promise<void>) => drains.push(done));
  await Promise.all(drains);
}
