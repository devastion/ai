import { VERSION } from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';

const ICONS = {
  apple: '\u{f179}',
  computer: '\u{f109}',
  editor: '\u{e62b}',
  pi: '\u{f120}',
  folder: '\u{f07b}',
  branch: '\u{e725}',
  model: '\u{f0e7}',
} as const;

export interface Facts {
  os: string;
  arch: string;
  editor: string;
  project: string;
  branch: string;
  model: string;
}

export interface RowOptions {
  nerdFont: boolean;
  project: boolean;
  model: boolean;
}

export function detailRows(
  facts: Facts,
  options: RowOptions,
  theme: Pick<Theme, 'fg'>,
): Array<Array<string>> {
  const icon = (glyph: string) =>
    options.nerdFont ? `${theme.fg('accent', glyph)} ` : '';
  const label = (text: string) => theme.fg('muted', text);
  const osIcon = facts.os.startsWith('macOS') ? ICONS.apple : ICONS.computer;
  const branch = facts.branch
    ? `  ${icon(ICONS.branch)}${theme.fg('syntaxString', facts.branch)}`
    : '';
  const host = [
    `${icon(osIcon)}${theme.fg('text', facts.os)}${label(` · ${facts.arch}`)}`,
    `${icon(ICONS.editor)}${label('Editor:')} ${theme.fg('syntaxString', facts.editor)}`,
    `${icon(ICONS.pi)}${label('Pi')} ${theme.fg('syntaxNumber', VERSION)}`,
  ];
  const session = [
    ...(options.project
      ? [`${icon(ICONS.folder)}${theme.fg('text', facts.project)}${branch}`]
      : []),
    ...(options.model
      ? [`${icon(ICONS.model)}${theme.fg('text', facts.model)}`]
      : []),
  ];
  return [host, session];
}
