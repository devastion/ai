import { restoreClipboard, snapshotClipboard, waitUntil } from './clipboard';
import { deliverText } from './deliver';
import type { Agent } from './agents';
import { keyboardReady } from './permissions';

const COPY_TIMEOUT_SECONDS = 0.5;
const RELEASE_TIMEOUT_SECONDS = 1;
const IDLE_MODIFIER = /^(caps|fn)/i;

let sending = false;

function modifiersReleased(): boolean {
  return !hs.eventtap
    .currentModifiers()
    .some((modifier) => !IDLE_MODIFIER.test(modifier));
}

export function sendClipboardText(): void {
  void deliverText(hs.pasteboard.readString() ?? '', 'clipboard');
}

export function sendClipboardTo(agent: Agent): void {
  void deliverText(hs.pasteboard.readString() ?? '', 'clipboard', agent);
}

export async function sendSelection(): Promise<void> {
  if (sending || !keyboardReady()) {
    return;
  }
  sending = true;
  try {
    await waitUntil(RELEASE_TIMEOUT_SECONDS, modifiersReleased);
    const previousText = hs.pasteboard.readString() ?? '';
    const previousItems = snapshotClipboard();
    const before = hs.pasteboard.changeCount;
    hs.eventtap.keyStroke(['cmd'], 'c');
    const copied = await waitUntil(
      COPY_TIMEOUT_SECONDS,
      () => hs.pasteboard.changeCount !== before,
    );
    if (!copied) {
      await deliverText(previousText, 'clipboard');
      return;
    }
    const selection = hs.pasteboard.readString() ?? '';
    restoreClipboard(previousItems);
    await deliverText(
      selection === '' ? previousText : selection,
      selection === '' ? 'clipboard' : 'selection',
    );
  } finally {
    sending = false;
  }
}
