import { deliverText } from './deliver';
import { alert, error } from './log';
import { screenReady } from './permissions';

const SCREENCAPTURE = '/usr/sbin/screencapture';

let capturing = false;

export async function captureText(): Promise<void> {
  if (capturing || !screenReady()) {
    return;
  }
  capturing = true;
  const path = `${hs.fs.tempDirectory()}/pi-ocr-${Date.now()}.png`;
  try {
    await hs.task.runAsync(SCREENCAPTURE, ['-i', '-x', path]);
    if (!hs.fs.exists(path)) {
      return;
    }
    const result = await hs.ocr.recognizeText(path);
    await deliverText(result.text.trim(), 'captured text');
  } catch (error_) {
    error(`text capture failed: ${String(error_)}`);
    alert(
      'Could not capture text: does Hammerspoon have Screen Recording permission?',
    );
  } finally {
    capturing = false;
    if (hs.fs.exists(path)) {
      hs.fs.deletePath(path);
    }
  }
}
