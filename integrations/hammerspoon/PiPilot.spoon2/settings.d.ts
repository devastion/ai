// Generated from init.ts by scripts/build.ts: do not edit.
export declare const DEFAULT_FEATURES: {
    context: boolean;
    ocr: boolean;
    panel: boolean;
    notify: boolean;
    menu: boolean;
};
export type Feature = keyof typeof DEFAULT_FEATURES;
export type PanelStyle = 'auto' | 'canvas' | 'web';
export interface ProjectEntry {
    root: string;
    command?: string;
    args?: Array<string>;
}
export type Project = string | ProjectEntry;
export interface Settings {
    features: Partial<Record<Feature, boolean>>;
    command: string;
    args: Array<string>;
    path: string;
    sessionDir: string | null;
    projects: Array<Project>;
    idleShutdownMinutes: number;
    stopGraceSeconds: number;
    panelLines: number;
    panelSeconds: number;
    maxContextChars: number;
    panelStyle: PanelStyle;
    resumeLastSession: boolean;
    abortActionAfterSeconds: number;
    reportToPi: boolean;
}
export declare function bindSettings(settings: Settings): void;
export declare function settings(): Settings;
export declare function featureOn(name: Feature): boolean;
