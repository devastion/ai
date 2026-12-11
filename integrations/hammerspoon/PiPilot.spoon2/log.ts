export const LOG = '[PiPilot]';

export function log(message: string): void {
  console.log(`${LOG} ${message}`);
}

export function logError(error: unknown): void {
  console.error(`${LOG} ${String(error)}`);
}

export function alertUser(message: string): void {
  hs.ui.alert(message).show();
}
