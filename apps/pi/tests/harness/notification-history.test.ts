import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import {
  clearNotificationHistory,
  notificationHistory,
  recordNotification,
  resetNotificationHistory,
  setNotificationMask,
} from '../../lib/notification-history.ts';

describe('notification history', () => {
  beforeEach(resetNotificationHistory);
  afterEach(resetNotificationHistory);

  test('retains the newest fifty records', () => {
    for (let index = 0; index < 51; index++) {
      recordNotification(`Notice ${index}`, 'info');
    }
    const records = notificationHistory();
    expect(records).toHaveLength(50);
    expect(records[0]?.message).toBe('Notice 50');
    expect(records.at(-1)?.message).toBe('Notice 1');
  });

  test('marks messages that exceed the retained size bound', () => {
    recordNotification('x'.repeat(20_001), 'warning');
    const record = notificationHistory()[0];
    expect(record?.message).toHaveLength(20_000);
    expect(record?.truncated).toBe(true);
  });

  test('clears records on request without dropping the session mask', () => {
    setNotificationMask((text) =>
      text.replaceAll('sensitive phrase', '[masked]'),
    );
    recordNotification('sensitive phrase', 'error');
    clearNotificationHistory();
    expect(notificationHistory()).toEqual([]);
    recordNotification('sensitive phrase', 'error');
    expect(notificationHistory()[0]?.message).toBe('[masked]');
  });
});
