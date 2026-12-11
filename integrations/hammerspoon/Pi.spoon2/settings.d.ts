// Generated from init.ts by scripts/build.ts: do not edit.
export interface Features {
    notify: boolean;
    focus: boolean;
    awake: boolean;
    clip: boolean;
    ocr: boolean;
}
export type NotifyActions = 'reply' | 'all' | 'none';
export interface Settings {
    features: Partial<Features>;
    terminals: Array<string>;
    awakeCapMinutes: number;
    staleAfterMinutes: number;
    notifyMinSeconds: number;
    notifyActions: NotifyActions;
    announceWhenLocked: boolean;
}
export declare const DEFAULT_FEATURES: Features;
export declare const MINUTE_MS = 60000;
export declare function bindSettings(settings: Settings): void;
export declare function settings(): Settings;
export declare function featureOn(name: keyof Features): boolean;
