// Generated from init.ts by scripts/build.ts: do not edit.
import type { AgentPayload, PayloadState } from './payload';
export type AgentState = Exclude<PayloadState, 'ended'>;
export interface Agent extends AgentPayload {
    state: AgentState;
    since: number;
    heardAt: number;
}
export declare const STATE_ORDER: ReadonlyArray<AgentState>;
export declare const STATE_SYMBOLS: Record<AgentState, string>;
export declare const agents: Map<string, Agent>;
export declare function basename(path: string): string;
export declare function labelOf(agent: Agent): string;
export declare function payloadProblem(value: unknown): string | undefined;
export declare function isPayload(value: unknown): value is AgentPayload;
export declare function inState(state: AgentState): Array<Agent>;
export declare function mostRecentlyHeard(): Agent | undefined;
export declare function sortedAgents(): Array<Agent>;
