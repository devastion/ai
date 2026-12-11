// Generated from init.ts by scripts/build.ts: do not edit.
declare const pi: {
    features: {
        focus: boolean;
        awake: boolean;
    };
    terminals: string[];
    awakeCapMinutes: number;
    staleAfterMinutes: number;
    handle: typeof handle;
    focus: typeof focus;
    focusWaiting: typeof focusWaiting;
    bindHotkeys: typeof bindHotkeys;
    start: typeof start;
    stop: typeof stop;
    shutdown: typeof shutdown;
};
declare function handle(payload: unknown): void;
declare function focus(id: string): void;
declare function focusWaiting(): void;
declare function bindHotkeys(mapping: unknown): typeof pi;
declare function start(): typeof pi;
declare function stop(): typeof pi;
declare function shutdown(): void;
export = pi;
