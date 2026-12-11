// Generated from init.ts by scripts/build.ts: do not edit.
import type { Agent } from './agents';
export type AgentKey = 'Enter' | 'Escape';
export declare function deliverText(text: string, label: string, chosen?: Agent): Promise<void>;
export declare function deliverReply(agent: Agent, text: string): Promise<void>;
export declare function deliverKey(agent: Agent, key: AgentKey): Promise<void>;
