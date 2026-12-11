import { warn } from './log';
import { MINUTE_MS, featureOn, settings } from './settings';

export type AwakeMode = 'auto' | 'on' | 'off';

const SLEEP_TYPE = 'systemIdle';

let mode: AwakeMode = 'auto';
let held = false;
let elsewhere = false;
let busySince: number | null = null;
let capped = false;

function hold(): void {
  if (held && !hs.power.isSleepPrevented(SLEEP_TYPE)) {
    held = false;
  }
  if (held) {
    return;
  }
  elsewhere = hs.power.isSleepPrevented(SLEEP_TYPE);
  if (!elsewhere) {
    held = hs.power.preventSleep(SLEEP_TYPE);
  }
}

export function releaseAwake(): void {
  elsewhere = false;
  if (held) {
    hs.power.allowSleep(SLEEP_TYPE);
    held = false;
  }
}

export function updateAwake(busy: boolean): void {
  if (!busy) {
    capped = false;
    busySince = null;
  } else if (busySince === null) {
    busySince = Date.now();
  }
  const overCap =
    busySince !== null &&
    Date.now() - busySince > settings().awakeCapMinutes * MINUTE_MS;
  if (overCap && !capped) {
    capped = true;
    warn(
      `the Mac may sleep again: the ${settings().awakeCapMinutes}-minute awake cap ran out`,
    );
  }
  const want =
    featureOn('awake') &&
    (mode === 'on' || (mode === 'auto' && busy && !capped));
  if (want) {
    hold();
  } else {
    releaseAwake();
  }
}

export function setAwakeMode(next: AwakeMode, busy: boolean): void {
  mode = next;
  capped = false;
  busySince = null;
  updateAwake(busy);
}

export function awakeSummary(): string {
  const status = held ? ' · holding' : elsewhere ? ' · held elsewhere' : '';
  return `${mode[0]?.toUpperCase() ?? ''}${mode.slice(1)}${status}`;
}

export function currentAwakeMode(): AwakeMode {
  return mode;
}
