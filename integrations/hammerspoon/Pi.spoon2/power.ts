let locked = false;
let listeners: Array<[HSPowerEvent, () => void]> = [];

function lock(): void {
  locked = true;
}

export function isLocked(): boolean {
  return locked;
}

export function startPower(onWake: () => void): void {
  const wake = (): void => {
    locked = false;
    onWake();
  };
  listeners = [
    ['screensDidLock', lock],
    ['screensDidUnlock', wake],
    ['systemDidWake', wake],
  ];
  for (const [event, listener] of listeners) {
    hs.power.on(event, listener);
  }
}

export function stopPower(): void {
  for (const [event, listener] of listeners) {
    hs.power.off(event, listener);
  }
  listeners = [];
  locked = false;
}
