export const DEFAULT_FEATURES = {
  context: true,
  ocr: false,
  panel: true,
  notify: true,
  menu: true,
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

let bound: Settings | undefined;

export function bindSettings(settings: Settings): void {
  bound = settings;
}

export function settings(): Settings {
  if (bound === undefined) {
    throw new Error('settings are not bound');
  }
  return bound;
}

export function featureOn(name: Feature): boolean {
  return settings().features[name] ?? DEFAULT_FEATURES[name];
}
