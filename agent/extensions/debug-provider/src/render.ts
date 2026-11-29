/* oxlint-disable unicorn/no-null -- JSON.stringify takes null as its replacer */
import type { CustomEntry, EntryRenderOptions, Theme } from '@earendil-works/pi-coding-agent';
import { Box, Text } from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';

import { formatMs, percent, readSummary } from './summary.ts';
import type { Summary } from './summary.ts';

const JSON_INDENT = 2;

/** One-line form: `⚙ provider/model · N events · TTFT x · duration · cache r%`. */
export function collapsedLine(summary: Summary): string {
  return [
    `⚙ ${summary.provider}/${summary.model}`,
    `${summary.events} events`,
    `TTFT ${formatMs(summary.ttftMs)}`,
    formatMs(summary.durationMs),
    `cache ${percent(summary.cacheHitRate)}`,
  ].join(' · ');
}

/** Every summary field, one per line. */
export function summaryLines(summary: Summary): string[] {
  const { usage } = summary;
  return [
    `capture #${summary.n}: ${summary.provider}/${summary.model} (${summary.api})`,
    `events: ${summary.events}${summary.truncated ? ' (truncated: buffer cap reached)' : ''}`,
    `TTFT: ${formatMs(summary.ttftMs)} · duration: ${formatMs(summary.durationMs)}`,
    `output speed: ${summary.outputTokensPerSec === null ? 'n/a' : `${summary.outputTokensPerSec.toFixed(1)} tokens/s`}`,
    `usage: input ${usage.input} · output ${usage.output} · cache read ${usage.cacheRead} · cache write ${usage.cacheWrite} · cost ${usage.cost}`,
    `cache hit rate: ${percent(summary.cacheHitRate)}`,
    `stop reason: ${summary.stopReason}`,
    `tool calls: ${summary.toolCalls.length === 0 ? 'none' : summary.toolCalls.join(', ')}`,
    `error: ${summary.error ?? 'none'}`,
    `file: ${summary.file ?? 'none'}`,
    `request file: ${summary.requestFile ?? 'none'}`,
  ];
}

function renderSummary(
  summary: Summary,
  options: EntryRenderOptions,
  theme: Theme,
  preview: (path: string) => unknown[] | undefined,
): Component {
  const box = new Box(1, 1, (text) => theme.bg('customMessageBg', text));
  if (!options.expanded) {
    const hint = options.keyHint('app.tools.expand', 'to expand');
    const line =
      summary.error === null ? collapsedLine(summary) : theme.fg('error', collapsedLine(summary));
    box.addChild(new Text(`${line} (${hint})`, 0, 0));
    return box;
  }
  const lines = summaryLines(summary).map((line) =>
    line.startsWith('error: ') && summary.error !== null ? theme.fg('error', line) : line,
  );
  box.addChild(new Text(lines.join('\n'), 0, 0));
  const events = summary.file === null ? undefined : preview(summary.file);
  if (events === undefined) {
    box.addChild(new Text('file unavailable', 0, 0));
  } else {
    const text = events.map((event) => JSON.stringify(event, null, JSON_INDENT)).join('\n');
    box.addChild(new Text(text, 0, 0));
    box.addChild(new Text(summary.file ?? '', 0, 0));
  }
  return box;
}

/** Builds the renderer of `debug-provider:capture` entries; `preview` reads the first events. */
export function createRenderer(
  preview: (path: string) => unknown[] | undefined,
): (
  entry: CustomEntry<Summary>,
  options: EntryRenderOptions,
  theme: Theme,
) => Component | undefined {
  return (entry, options, theme) => {
    const summary = readSummary(entry.data);
    return summary === undefined ? undefined : renderSummary(summary, options, theme, preview);
  };
}
