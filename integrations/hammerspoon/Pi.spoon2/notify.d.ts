// Generated from init.ts by scripts/build.ts: do not edit.
import type { Agent } from './agents';
export declare function withdraw(id: string): void;
export declare function withdrawAll(): void;
export declare function withdrawResolved(agents: ReadonlyMap<string, Agent>): void;
export declare function notifyEntered(agent: Agent, previous: Agent | undefined, onClick: (id: string) => void): void;
