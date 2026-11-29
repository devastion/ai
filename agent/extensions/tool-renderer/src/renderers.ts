import type { Theme, ToolRenderers } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';

import type { ToolName } from './config.ts';
import { extractMarkers, markerBlocks, stripMarkerBlocks } from './markers.ts';
import { resultText, summarise } from './summarise.ts';
import type { ResultLike, Tone } from './summarise.ts';

type RenderResult = NonNullable<ToolRenderers['renderResult']>;
type RenderContext = RenderResult extends (
  result: never,
  options: never,
  theme: never,
  context: infer Context,
) => unknown
  ? Context
  : never;
type ResultOptions = Parameters<RenderResult>[1];

export type CompactOptions = {
  /** Result lines to show when a row is expanded. Read at render time so config changes apply. */
  readonly expandedLines: () => number;
  /** Called with every component built here, so the caller can tell its own from the original's. */
  readonly track: (component: Component) => void;
  /** The tool's shell is "self": the renderer applies the configured padding itself. */
  readonly selfShell: boolean;
};

const BASH_COMMAND_LIMIT = 100;

const PARTIAL: Record<ToolName, string> = {
  read: 'reading…',
  bash: 'running…',
  edit: 'editing…',
  write: 'writing…',
  grep: 'searching…',
  find: 'searching…',
  ls: 'listing…',
};

const TONE_COLOR: Record<Tone, 'success' | 'error' | 'muted'> = {
  success: 'success',
  error: 'error',
  muted: 'muted',
};

function field(args: unknown, key: string): string | undefined {
  if (typeof args !== 'object' || args === null) {
    return undefined;
  }
  const value: unknown = Reflect.get(args, key);
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function numberField(args: unknown, key: string): number | undefined {
  if (typeof args !== 'object' || args === null) {
    return undefined;
  }
  const value: unknown = Reflect.get(args, key);
  return typeof value === 'number' ? value : undefined;
}

function shortenPath(path: string, cwd: string): string {
  if (cwd !== '' && path.startsWith(`${cwd}/`)) {
    return path.slice(cwd.length + 1);
  }
  return path;
}

function title(theme: Theme, label: string): string {
  return theme.fg('toolTitle', theme.bold(label));
}

function readRange(args: unknown): string {
  const offset = numberField(args, 'offset');
  const limit = numberField(args, 'limit');
  if (offset === undefined && limit === undefined) {
    return '';
  }
  return limit === undefined ? `:${String(offset)}` : `:${String(offset ?? 1)}+${String(limit)}`;
}

function editCount(args: unknown): number {
  const edits: unknown =
    typeof args === 'object' && args !== null ? Reflect.get(args, 'edits') : undefined;
  return Array.isArray(edits) ? edits.length : 1;
}

function lineCount(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/u, '').split('\n').length;
}

function oneLine(text: string, limit: number): string {
  const flat = text.replaceAll(/\s*\n\s*/gu, ' ⏎ ').trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

type Parts = { readonly label: string; readonly main: string; readonly extras: readonly string[] };

function inPath(shown: string | undefined): string[] {
  return shown === undefined ? [] : [` in ${shown}`];
}

function plain(value: string | undefined): string[] {
  return value === undefined ? [] : [` ${value}`];
}

const CALL_PARTS: Record<ToolName, (args: unknown, shown: string | undefined) => Parts> = {
  read: (args, shown) => ({
    label: 'read',
    main: shown ?? '…',
    extras: readRange(args) === '' ? [] : [readRange(args)],
  }),
  bash: (args) => {
    const timeout = numberField(args, 'timeout');
    return {
      label: '$',
      main: oneLine(field(args, 'command') ?? '…', BASH_COMMAND_LIMIT),
      extras: timeout === undefined ? [] : [` timeout ${String(timeout)}s`],
    };
  },
  edit: (args, shown) => {
    const count = editCount(args);
    return {
      label: 'edit',
      main: shown ?? '…',
      extras: [` · ${String(count)} ${count === 1 ? 'edit' : 'edits'}`],
    };
  },
  write: (args, shown) => {
    const content = field(args, 'content');
    return {
      label: 'write',
      main: shown ?? '…',
      extras: content === undefined ? [] : [` · ${String(lineCount(content))} lines`],
    };
  },
  grep: (args, shown) => ({
    label: 'grep',
    main: field(args, 'pattern') ?? '…',
    extras: [...inPath(shown), ...plain(field(args, 'glob'))],
  }),
  find: (args, shown) => ({
    label: 'find',
    main: field(args, 'pattern') ?? '…',
    extras: inPath(shown),
  }),
  ls: (_args, shown) => ({ label: 'ls', main: shown ?? '.', extras: [] }),
};

/** The call line: `<label> <main arg>` plus dim extras, per tool. */
export function formatCall(tool: ToolName, args: unknown, theme: Theme, cwd: string): string {
  const path = field(args, 'path');
  const { label, main, extras } = CALL_PARTS[tool](
    args,
    path === undefined ? undefined : shortenPath(path, cwd),
  );
  const tail = extras.map((extra) => theme.fg('dim', extra)).join('');
  return `${title(theme, label)} ${theme.fg('accent', main)}${tail}`;
}

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;

export function formatDuration(ms: number): string {
  if (ms < MS_PER_SECOND) {
    return `${String(Math.round(ms))}ms`;
  }
  if (ms < MS_PER_MINUTE) {
    return `${(ms / MS_PER_SECOND).toFixed(1)}s`;
  }
  const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND);
  return `${String(Math.floor(ms / MS_PER_MINUTE))}m${String(seconds)}s`;
}

function colourDiff(diff: string, theme: Theme): string[] {
  return diff.split('\n').map((line) => {
    if (line.startsWith('+')) {
      return theme.fg('toolDiffAdded', line);
    }
    return line.startsWith('-') ? theme.fg('toolDiffRemoved', line) : theme.fg('dim', line);
  });
}

function bodyLines(tool: ToolName, result: ResultLike, text: string, theme: Theme): string[] {
  const details = typeof result.details === 'object' ? result.details : undefined;
  const diff: unknown =
    details === null || details === undefined ? undefined : Reflect.get(details, 'diff');
  if (tool === 'edit' && typeof diff === 'string') {
    return colourDiff(diff, theme);
  }
  const body = stripMarkerBlocks(text);
  return body === '' ? [] : body.split('\n').map((line) => theme.fg('toolOutput', line));
}

type View = { options: ResultOptions; theme: Theme; context: RenderContext };

function resultLines(
  tool: ToolName,
  result: ResultLike,
  view: View,
  expandedLines: number,
): string[] {
  const { options, theme, context } = view;
  if (options.isPartial) {
    return [theme.fg('muted', PARTIAL[tool])];
  }
  const text = resultText(result);
  const summary = summarise(tool, result, context.args, context.isError);
  const extras = [...extractMarkers(text)];
  if (context.durationMs !== undefined) {
    extras.push(formatDuration(context.durationMs));
  }
  const head = [
    theme.fg(TONE_COLOR[summary.tone], summary.text),
    ...extras.map((extra) => theme.fg('dim', extra)),
  ].join(theme.fg('dim', ' · '));
  if (!options.expanded) {
    return [head];
  }
  const body = bodyLines(tool, result, text, theme);
  const shown = body.slice(0, expandedLines);
  const hidden = body.length - shown.length;
  const blocks = markerBlocks(text);
  return [
    head,
    ...shown,
    ...(hidden > 0 ? [theme.fg('muted', `… ${String(hidden)} more lines`)] : []),
    ...(blocks === '' ? [] : blocks.split('\n').map((line) => theme.fg('dim', line))),
  ];
}

/**
 * Compact `renderCall` and `renderResult` for one built-in tool. Each call builds a new
 * component: `context.lastComponent` may belong to another renderer, and `context.state` is shared
 * with them, so neither is touched.
 */
export function createCompactRenderers(
  tool: ToolName,
  options: CompactOptions,
): Required<Pick<ToolRenderers, 'renderCall' | 'renderResult'>> {
  function build(lines: readonly string[], context: RenderContext): Component {
    const component = new Text(lines.join('\n'), options.selfShell ? context.outputPad : 0, 0);
    options.track(component);
    return component;
  }
  return {
    renderCall: (args, theme, context) =>
      build([formatCall(tool, args, theme, context.cwd)], context),
    renderResult: (result, resultOptions, theme, context) =>
      build(
        resultLines(
          tool,
          result,
          { options: resultOptions, theme, context },
          options.expandedLines(),
        ),
        context,
      ),
  };
}
