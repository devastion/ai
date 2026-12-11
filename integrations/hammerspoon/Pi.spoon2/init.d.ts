// Generated from init.ts by scripts/build.ts: do not edit.
import { sendClipboardText } from './clip';
declare const pi: {
    features: {
        notify: boolean;
        focus: boolean;
        awake: boolean;
        clip: boolean;
        ocr: boolean;
    };
    terminals: string[];
    awakeCapMinutes: number;
    staleAfterMinutes: number;
    notifyMinSeconds: number;
    notifyActions: "all";
    announceWhenLocked: boolean;
    handle: typeof handle;
    focus: typeof focus;
    focusWaiting: typeof focusWaiting;
    chooseSession: typeof chooseSession;
    bindings: {
        focusWaiting: () => void;
        chooseSession: () => void;
        sendClipboard: () => void;
        captureText: () => void;
    };
    sendClipboard: typeof sendClipboardText;
    start: typeof start;
    stop: typeof stop;
    shutdown: typeof shutdown;
};
declare function handle(payload: unknown): void;
declare function focus(id: string): void;
declare function focusWaiting(): void;
declare function chooseSession(): void;
declare function start(): typeof pi;
declare function stop(): typeof pi;
declare function shutdown(): void;
export = pi;
