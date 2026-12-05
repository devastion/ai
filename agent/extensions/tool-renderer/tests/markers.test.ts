import { describe, expect, it } from 'vitest';

import { extractMarkers, stripMarkerBlocks } from '../src/markers.ts';

const DIAGNOSTICS = [
  '<diagnostics checker="tsc" file="a.ts" count="2">',
  'a.ts:1:1 error one',
  'a.ts:2:1 error two',
  '</diagnostics>',
].join('\n');

describe('extractMarkers', () => {
  it('counts diagnostics across blocks', () => {
    const text = `ok\n\n${DIAGNOSTICS}\n<diagnostics checker="oxlint" scope="elsewhere" count="1">\nx\n</diagnostics>`;

    expect(extractMarkers(text)).toStrictEqual(['⚠ 3 diagnostics']);
  });

  it('reports a pending or timed-out checker', () => {
    expect(extractMarkers('<diagnostics checker="tsc" status="pending"/>')).toStrictEqual(['diagnostics pending']);
    expect(extractMarkers('<diagnostics checker="tsc" status="timeout">slow</diagnostics>')).toStrictEqual([
      'diagnostics timeout',
    ]);
  });

  it('ignores a clean block', () => {
    expect(extractMarkers('<diagnostics checker="tsc" file="a.ts" count="0">clean</diagnostics>')).toStrictEqual([]);
  });

  it('names the rules file without its extension', () => {
    const text = '<rules file="sql.md" applies-to="**/*.sql">\nuse CTEs\n</rules>';

    expect(extractMarkers(text)).toStrictEqual(['rules: sql']);
  });

  it('reads the output-filter note', () => {
    const text = 'x\n[output-filter: removed 12 lines (ansi, dedupe). Full output: /tmp/f]';

    expect(extractMarkers(text)).toStrictEqual(['filtered −12']);
  });

  it('counts redactions', () => {
    expect(extractMarkers('a [REDACTED:token] b [REDACTED:email]')).toStrictEqual(['2 redacted']);
  });

  it('gives no tags for plain text and never throws on odd input', () => {
    expect(extractMarkers('plain <diagnostics broken')).toStrictEqual([]);
    expect(extractMarkers('')).toStrictEqual([]);
  });
});

describe('stripMarkerBlocks', () => {
  it('removes every block and keeps the output', () => {
    const text = [
      'real output',
      '',
      DIAGNOSTICS,
      '<rules file="sql.md" applies-to="*.sql">',
      'rule',
      '</rules>',
      '<diagnostics checker="tsc" status="pending"/>',
      '[output-filter: removed 3 lines (dedupe). Full output: /tmp/f]',
    ].join('\n');

    expect(stripMarkerBlocks(text)).toBe('real output');
  });

  it('leaves text without blocks unchanged', () => {
    expect(stripMarkerBlocks('a\n\nb')).toBe('a\n\nb');
  });
});
