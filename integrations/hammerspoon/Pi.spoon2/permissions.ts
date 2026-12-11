import { alert } from './log';

export function screenReady(): boolean {
  if (hs.permissions.checkScreenRecording()) {
    return true;
  }
  hs.permissions.requestScreenRecording();
  alert('Hammerspoon needs Screen Recording permission to capture text');
  return false;
}

export function keyboardReady(): boolean {
  if (!hs.permissions.checkAccessibility()) {
    hs.permissions.requestAccessibility();
    alert('Hammerspoon needs Accessibility permission to type for you');
    return false;
  }
  if (!hs.permissions.checkEventPosting()) {
    hs.permissions.requestEventPosting();
    alert('Hammerspoon needs permission to post keyboard events');
    return false;
  }
  return true;
}
