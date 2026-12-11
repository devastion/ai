export interface Glyphs {
  branch: string;
  clock: string;
  up: string;
  down: string;
  barFull: string;
  barEmpty: string;
  warning: string;
  critical: string;
  separator: string;
  ellipsis: string;
}

export const UNICODE: Glyphs = {
  branch: '⎇',
  clock: '⏱',
  up: '↑',
  down: '↓',
  barFull: '█',
  barEmpty: '░',
  warning: '⚠',
  critical: '✗',
  separator: '·',
  ellipsis: '…',
};

export const ASCII: Glyphs = {
  branch: 'git:',
  clock: 't',
  up: '^',
  down: 'v',
  barFull: '#',
  barEmpty: '.',
  warning: '!',
  critical: 'x',
  separator: '|',
  ellipsis: '~',
};
