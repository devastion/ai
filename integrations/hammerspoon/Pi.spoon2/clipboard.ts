const POLL_SECONDS = 0.02;
const DYNAMIC_PREFIX = 'dyn.';
const TRANSIENT_TYPE = 'org.nspasteboard.TransientType';

type ClipboardItems = Array<Record<string, Uint8Array>>;

export function snapshotClipboard(): ClipboardItems {
  const types = hs.pasteboard.types();
  const stable = types.filter((type) => !type.startsWith(DYNAMIC_PREFIX));
  if (stable.length === 0) {
    return types.length === 0 ? [] : hs.pasteboard.readItems();
  }
  return hs.pasteboard.readItems({ types: stable });
}

export function restoreClipboard(items: ClipboardItems): void {
  if (items.length === 0) {
    hs.pasteboard.clear();
    return;
  }
  const marked = items.map((item, index) =>
    index === 0 ? { ...item, [TRANSIENT_TYPE]: new Uint8Array() } : item,
  );
  if (!hs.pasteboard.writeItems(marked)) {
    hs.pasteboard.writeItems(items);
  }
}

export function waitUntil(
  timeoutSeconds: number,
  check: () => boolean,
): Promise<boolean> {
  return new Promise((resolve) => {
    let waited = 0;
    const timer = hs.timer.doEvery(POLL_SECONDS, () => {
      waited += POLL_SECONDS;
      const ok = check();
      if (ok || waited >= timeoutSeconds) {
        timer.stop();
        resolve(ok);
      }
    });
  });
}
