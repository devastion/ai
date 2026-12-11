// Generated from init.ts by scripts/build.ts: do not edit.
import type { Agent } from './agents';
import type { AgentKey } from './deliver';
export interface NotifyHandlers {
    focus: (id: string) => void;
    reply: (agent: Agent, text: string) => void;
    answer: (agent: Agent, key: AgentKey) => void;
}
export declare function withdraw(id: string): void;
export declare function withdrawAll(): void;
export declare function withdrawResolved(agents: ReadonlyMap<string, Agent>): void;
export declare function notifyEntered(agent: Agent, previous: Agent | undefined, handlers: NotifyHandlers): void;
