// Generated from init.ts by scripts/build.ts: do not edit.
import type { Agent } from './agents';
interface TmuxAgent extends Agent {
    tmuxPane: string;
    tmuxSocket: string;
    tmuxBin: string;
}
export declare function isTmuxAgent(agent: Agent): agent is TmuxAgent;
export declare function paneTitle(agent: TmuxAgent): string | undefined;
export declare function paneInView(agent: TmuxAgent, focusedTitle: string | null): boolean;
export declare function queryServers(watched: Iterable<Agent>, done: () => void): void;
export declare function forgetServers(): void;
export declare function switchToPane(agent: TmuxAgent): Promise<boolean>;
export declare function sendKeys(agent: TmuxAgent, keys: ReadonlyArray<string>): Promise<boolean>;
export declare function pasteIntoPane(agent: TmuxAgent, file: string): Promise<boolean>;
export {};
