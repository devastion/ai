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

export const DEFAULT_FEATURES: Features = {
  notify: true,
  focus: true,
  awake: true,
  clip: true,
  ocr: true,
};

export const MINUTE_MS = 60_000;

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

export function featureOn(name: keyof Features): boolean {
  return settings().features[name] ?? DEFAULT_FEATURES[name];
}
