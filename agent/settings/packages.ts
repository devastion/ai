import type { PiSettings } from '../types/settings.ts';

export const packages: NonNullable<PiSettings['packages']> = [
  'npm:@ff-labs/pi-fff',
  'npm:@tintinweb/pi-subagents',
  'npm:@tintinweb/pi-tasks',
  'npm:modern-web-guidance',
  'pi-web-access',
];

// Pi-Bolt swaps the upstream packages above for pinned forks.
export const piBolt: NonNullable<PiSettings['piBolt']> = {
  packages: [
    '-npm:@tintinweb/pi-subagents',
    'npm:opensec-pi-subagents@0.20.13',
    '-npm:@ff-labs/pi-fff',
    'npm:opensec-pi-fff@0.11.2',
  ],
  packagesOverlay: true,
};
