import { redact } from './secrets.ts';

export interface NotificationRecord {
  createdAt: number;
  level: 'info' | 'warning' | 'error';
  message: string;
  truncated: boolean;
}

interface Store {
  records: Array<NotificationRecord>;
  mask: (text: string) => string;
}

declare global {
  var __devastionPiNotificationHistory: Store | undefined;
}

const limit = 50;
const messageLimit = 20_000;
const store = (globalThis.__devastionPiNotificationHistory ??= {
  records: [],
  mask: redact,
});

export function recordNotification(
  message: string,
  level: NotificationRecord['level'],
): void {
  const safe = redact(store.mask(message));
  store.records.push({
    createdAt: Date.now(),
    level,
    message: safe.slice(0, messageLimit),
    truncated: safe.length > messageLimit,
  });
  if (store.records.length > limit) {
    store.records.splice(0, store.records.length - limit);
  }
}

export function setNotificationMask(next: (text: string) => string): void {
  store.mask = next;
}

export function notificationHistory(): ReadonlyArray<NotificationRecord> {
  return [...store.records].toReversed();
}

export function clearNotificationHistory(): void {
  store.records.length = 0;
}

export function resetNotificationHistory(): void {
  clearNotificationHistory();
  store.mask = redact;
}
