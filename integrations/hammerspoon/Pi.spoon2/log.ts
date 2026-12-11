const LOG = '[Pi]';
const ALERT_SECONDS = 1.5;
const reported = new Set<string>();

export function warn(message: string): void {
  console.warn(`${LOG} ${message}`);
}

export function error(message: string): void {
  console.error(`${LOG} ${message}`);
}

export function warnOnce(key: string, message: string): void {
  if (reported.has(key)) {
    return;
  }
  reported.add(key);
  warn(message);
}

export function alert(message: string): void {
  hs.ui.alert(message).duration(ALERT_SECONDS).show();
}
