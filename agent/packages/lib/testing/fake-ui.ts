export type Notification = { message: string; type: string | undefined };

/** What every fake UI records: notifications and footer statuses. */
export type UiRecord = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
};

export function createUiRecord(): UiRecord {
  return { notifications: [], statuses: new Map() };
}

/** The `notify` and `setStatus` methods of `ctx.ui`, recording into `record`. */
export function recordingUi(record: UiRecord): {
  notify: (message: string, type?: string) => void;
  setStatus: (key: string, text: string | undefined) => void;
} {
  return {
    notify: (message, type) => {
      record.notifications.push({ message, type });
    },
    setStatus: (key, text) => {
      record.statuses.set(key, text);
    },
  };
}
