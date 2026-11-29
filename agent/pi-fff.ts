import type { PiFffConfig } from './types/pi-fff.ts';

export const piFff: PiFffConfig = {
  mode: 'override',
  enableFsRootScanning: false,
  enableHomeDirScanning: false,
  warnOnHomeDirScan: true,
  followSymlinks: true,
};
