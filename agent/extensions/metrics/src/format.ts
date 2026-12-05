/* oxlint-disable eslint/no-magic-numbers, unicorn/max-nested-calls, unicorn/no-immediate-mutation, unicorn/prefer-single-call -- text layout: one flat list of section lines */
import type { Stats } from './aggregate.ts';

/** Stats to aligned text (metrics spec §6). Pure. */

const SECONDS = 1000;
const MINUTE = 60;
const PERCENT = 100;
const MAX_LISTED = 30;

function pad(rows: ReadonlyArray<readonly string[]>): string[] {
  const widths: number[] = [];
  for (const row of rows) {
    for (const [i, cell] of row.entries()) {
      widths[i] = Math.max(widths[i] ?? 0, cell.length);
    }
  }
  return rows.map((row) =>
    row
      .map((cell, i) => (i === 0 ? cell.padEnd(widths[i] ?? 0) : cell.padStart(widths[i] ?? 0)))
      .join('  ')
      .trimEnd(),
  );
}

export function duration(ms: number): string {
  const s = ms / SECONDS;
  if (s < MINUTE) {
    return `${s.toFixed(1)}s`;
  }
  return `${Math.floor(s / MINUTE)}m${String(Math.round(s % MINUTE)).padStart(2, '0')}s`;
}

function percent(fraction: number): string {
  return `${(fraction * PERCENT).toFixed(0)}%`;
}

function tokens(n: number): string {
  return n.toLocaleString('en-US');
}

function section(title: string, lines: readonly string[]): string[] {
  return ['', title, ...lines.map((line) => `  ${line}`)];
}

export function formatStats(stats: Stats, heading: string): string {
  const { runs, cost, interventions: iv } = stats;
  const out: string[] = [heading];

  out.push(
    ...section(
      'Runs',
      pad([
        ['count', String(runs.count)],
        ['duration median / p90', `${duration(runs.medianMs)} / ${duration(runs.p90Ms)}`],
        ['aborted', `${runs.abortedPct.toFixed(0)}%`],
        ['turns median', String(runs.medianTurns)],
      ]),
    ),
    ...section(
      'Cost and tokens',
      pad([
        ['total cost', `$${cost.total.toFixed(2)}`],
        ['input tokens', tokens(cost.input)],
        ['output tokens', tokens(cost.output)],
        ['cache hit rate', percent(cost.cacheHitRate)],
        ['cost per run', `$${cost.perRun.toFixed(2)}`],
      ]),
    ),
  );
  out.push(
    ...section(
      'Observed assistant usage by provider / model',
      stats.usageByModel.length === 0
        ? ['none']
        : [
            'Cost coverage: reported / responses; missing and legacy zero (ambiguous) shown separately.',
            ...pad([
              [
                'provider',
                'model',
                'responses',
                'input',
                'output',
                'cache read',
                'cache write',
                'reported cost',
                'coverage',
                'missing',
                'ambiguous',
              ],
              ...stats.usageByModel.map((u) => [
                u.provider,
                u.model,
                String(u.responses),
                tokens(u.input),
                tokens(u.output),
                tokens(u.cacheRead),
                tokens(u.cacheWrite),
                `$${u.reportedCost.toFixed(4)}`,
                `${u.reported}/${u.responses}`,
                String(u.missing),
                String(u.ambiguous),
              ]),
            ]),
          ],
    ),
  );
  out.push(
    ...section(
      'Tools',
      stats.tools.length === 0
        ? ['none']
        : pad([
            ['tool', 'calls', 'errors', 'median'],
            ...stats.tools.map((t) => [
              t.tool,
              String(t.calls),
              percent(t.errorRate),
              duration(t.medianMs),
            ]),
          ]),
    ),
  );
  if (stats.bash.length > 0) {
    out.push(
      ...section(
        'Top bash commands',
        pad([
          ['cmd', 'calls', 'errors'],
          ...stats.bash.map((b) => [b.cmd, String(b.calls), percent(b.errorRate)]),
        ]),
      ),
    );
  }
  out.push(
    ...section(
      'Skills',
      stats.skills.length === 0
        ? ['no reads']
        : pad(stats.skills.map((s) => [s.skill, String(s.reads)])),
    ),
  );
  if (stats.unreadSkills.length > 0) {
    const shown = stats.unreadSkills.slice(0, MAX_LISTED);
    const more = stats.unreadSkills.length - shown.length;
    out.push(
      ...section('Skills with zero reads', [
        shown.join(', ') + (more > 0 ? ` (+${more} more)` : ''),
      ]),
    );
  }
  out.push(
    ...section(
      'Subagents',
      stats.subagents.length === 0
        ? ['none']
        : pad([
            ['agent', 'runs', 'median', 'blocked/partial'],
            ...stats.subagents.map((a) => [
              a.agent,
              String(a.runs),
              duration(a.medianMs),
              percent(a.blockedRate),
            ]),
          ]),
    ),
  );
  const decisions = Object.entries(iv.guardDecisions)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([decision, n]) => `${decision} ${n}`)
    .join(', ');
  out.push(
    ...section(
      'Interventions',
      pad([
        ['guard decisions', decisions === '' ? '0' : decisions],
        ['loop-guard signals / stops', `${iv.loopSignals} / ${iv.loopStops}`],
        [
          'verify-gate pass rate / mean rounds',
          iv.verifyResults === 0
            ? 'n/a'
            : `${percent(iv.verifyPassRate)} / ${iv.verifyMeanRounds.toFixed(1)}`,
        ],
        ['edit-safety blocks', String(iv.editBlocks)],
        ['redactions', String(iv.redactions)],
      ]),
    ),
  );
  return out.join('\n');
}
