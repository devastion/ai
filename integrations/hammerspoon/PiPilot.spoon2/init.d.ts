// Generated from init.ts by scripts/build.ts: do not edit.
import type { DisplayState } from './rpc.js';
declare const DEFAULT_FEATURES: {
    context: boolean;
    ocr: boolean;
    panel: boolean;
    notify: boolean;
    menu: boolean;
};
declare const pilot: {
    features: Partial<typeof DEFAULT_FEATURES>;
    command: string;
    args: Array<string>;
    path: string;
    sessionDir: string | null;
    projects: Array<string>;
    idleShutdownMinutes: number;
    stopGraceSeconds: number;
    panelLines: number;
    panelSeconds: number;
    maxContextChars: number;
    bindings: {
        prompt: typeof promptAction;
        promptWithOcr: typeof promptWithOcrAction;
        steer: typeof steerAction;
        followUp: typeof followUpAction;
        abort: typeof abortAction;
        newSession: typeof newSessionAction;
        togglePanel: typeof togglePanelAction;
        switchProject: typeof switchProjectAction;
    };
    processes: typeof listProcesses;
    start: typeof start;
    stop: typeof stop;
    shutdown: typeof shutdown;
};
declare function listProcesses(): Array<{
    root: string;
    state: DisplayState;
}>;
declare function promptAction(): void;
declare function promptWithOcrAction(): void;
declare function steerAction(): void;
declare function followUpAction(): void;
declare function abortAction(): void;
declare function newSessionAction(): void;
declare function togglePanelAction(): void;
declare function switchProjectAction(): void;
declare function start(): typeof pilot;
declare function stop(): typeof pilot;
declare function shutdown(): void;
export = pilot;
