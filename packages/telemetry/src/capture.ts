import type { TelemetryOptions } from './config.ts';

export const CAPTURE_ENV = 'OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT';

const SIGNALS = {
  NO_CONTENT: { spans: false, events: false },
  SPAN_ONLY: { spans: true, events: false },
  EVENT_ONLY: { spans: false, events: true },
  SPAN_AND_EVENT: { spans: true, events: true },
} as const;

export type CaptureSetting = keyof typeof SIGNALS;

export interface Capture {
  setting: CaptureSetting;
  source: 'option' | 'environment' | 'default';
  spans: boolean;
  events: boolean;
}

function isSetting(value: string): value is CaptureSetting {
  return Object.hasOwn(SIGNALS, value);
}

function toCapture(
  setting: CaptureSetting,
  source: Capture['source'],
): Capture {
  return { setting, source, ...SIGNALS[setting] };
}

export function resolveCapture(
  option: TelemetryOptions['content']['capture'],
  env: string | undefined,
): Capture {
  if (option !== '') {
    return toCapture(option, 'option');
  }
  if (env === undefined || env.trim() === '') {
    return toCapture('NO_CONTENT', 'default');
  }
  const upper = env.trim().toUpperCase();
  return toCapture(isSetting(upper) ? upper : 'NO_CONTENT', 'environment');
}
