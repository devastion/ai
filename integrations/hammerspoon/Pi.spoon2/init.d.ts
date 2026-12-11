// Generated from init.ts by scripts/build.ts: do not edit.
declare const pi: {
    /** Which features run. Others an older config names are ignored, with one warning. */
    features: {
        focus: boolean;
        awake: boolean;
    };
    /** Terminal bundle ids, in order; focusing an agent activates the first one running. */
    terminals: string[];
    /** The longest the Spoon keeps the Mac awake in one go. */
    awakeCapMinutes: number;
    /** An agent not heard from for this long is dropped (a working agent re-sends its state every 5 minutes). */
    staleAfterMinutes: number;
    handle: typeof handle;
    focus: typeof focus;
    focusWaiting: typeof focusWaiting;
    bindHotkeys: typeof bindHotkeys;
    start: typeof start;
    stop: typeof stop;
    shutdown: typeof shutdown;
};
/** Receives one message from the hammerspoon extension. */
declare function handle(payload: unknown): void;
/** Brings the agent's terminal forward and, in tmux, switches the most recent client to its pane. */
declare function focus(id: string): void;
/** Focuses the agent that has waited longest for the user, else the one that finished last. */
declare function focusWaiting(): void;
/** The Spoon binds no hotkeys; this accepts the `hotkeys` option of `hs.spoons.use()` so an older config still loads. */
declare function bindHotkeys(mapping: unknown): typeof pi;
/** Starts the menu bar item (with the focus feature) and the stale-agent sweep. Safe to call twice. */
declare function start(): typeof pi;
/** Removes the menu bar item, stops the sweep and lets the Mac sleep. Safe to call twice. */
declare function stop(): typeof pi;
/** Releases the sleep assertion, which would otherwise outlast the config. */
declare function shutdown(): void;
export = pi;
