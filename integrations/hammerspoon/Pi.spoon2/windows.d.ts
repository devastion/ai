// Generated from init.ts by scripts/build.ts: do not edit.
import type { Agent } from './agents';
export declare function isInView(agent: Agent): boolean;
export declare function isFocusedAgent(agent: Agent): boolean;
export declare function focusAgent(agent: Agent): void;
export declare function syncFocusWatcher(onFocus: () => void): void;
export declare function stopFocusWatcher(): void;
