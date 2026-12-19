import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import {
  clearNotificationHistory,
  notificationHistory,
  resetNotificationHistory,
  setNotificationMask,
} from '../lib/notification-history.ts';
import { sessionMask } from '../lib/secrets.ts';
import { inspectPick, inspectText } from '../lib/ui/inspect.ts';
import { toast } from '../lib/ui/toast.ts';

export default function notifications(pi: ExtensionAPI): void {
  pi.on('session_start', () => {
    resetNotificationHistory();
    setNotificationMask(sessionMask(pi.events).mask);
  });
  pi.on('session_tree', () => {
    resetNotificationHistory();
    setNotificationMask(sessionMask(pi.events).mask);
  });
  pi.on('session_shutdown', resetNotificationHistory);
  pi.registerCommand('notifications', {
    description: 'Browse or clear recent notifications',
    async handler(args, ctx) {
      if (args.trim() === 'clear') {
        toast(ctx, 'Notification history cleared.', 'info');
        clearNotificationHistory();
        return;
      }
      if (args.trim()) {
        toast(ctx, 'Usage: /notifications [clear]', 'warning');
        return;
      }
      const records = notificationHistory();
      if (!records.length) {
        toast(ctx, 'No notification history.', 'info');
        return;
      }
      const items = records.map((record, index) => ({
        value: String(index),
        label: `${new Date(record.createdAt).toLocaleTimeString()} · ${record.level} · ${record.message}`,
      }));
      const selected = await inspectPick(ctx, 'Notification history', items);
      if (selected === undefined) {
        return;
      }
      const record = records[Number(selected)];
      if (record) {
        await inspectText(
          ctx,
          `${record.level} · ${new Date(record.createdAt).toLocaleString()}`,
          `${record.message}${record.truncated ? '\n\n[Message truncated after 20,000 characters.]' : ''}`,
        );
      }
    },
  });
}
