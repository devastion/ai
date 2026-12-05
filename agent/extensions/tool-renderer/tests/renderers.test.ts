import type { Theme } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';

import type { ToolName } from '../src/config.ts';
import { createCompactRenderers, formatCall, formatDuration } from '../src/renderers.ts';

const theme = {
  fg: (color: string, text: string) => `[${color}]${text}[/${color}]`,
  bold: (text: string) => `<b>${text}</b>`,
} as unknown as Theme;

function ignore(): void {
  // The tests do not need to know which components were built.
}

type Overrides = {
  args?: unknown;
  isError?: boolean;
  expanded?: boolean;
  durationMs?: number | undefined;
  isPartial?: boolean;
};

function context(overrides: Overrides): never {
  return {
    args: overrides.args ?? {},
    cwd: '/proj',
    isError: overrides.isError ?? false,
    isPartial: overrides.isPartial ?? false,
    expanded: overrides.expanded ?? false,
    durationMs: overrides.durationMs,
    outputPad: 1,
    lastComponent: undefined,
    state: {},
  } as never;
}

function result(
  tool: ToolName,
  output: { text: string; details?: unknown },
  overrides: Overrides = {},
  lines = 20,
): string {
  const renderers = createCompactRenderers(tool, {
    expandedLines: () => lines,
    track: ignore,
    selfShell: false,
  });
  const component = renderers.renderResult(
    { content: [{ type: 'text', text: output.text }], details: output.details },
    { expanded: overrides.expanded ?? false, isPartial: overrides.isPartial ?? false },
    theme,
    context(overrides),
  );
  return component
    .render(400)
    .map((line) => line.trimEnd())
    .join('\n');
}

describe('formatCall', () => {
  it('shows the main argument per tool', () => {
    expect(formatCall('read', { path: '/proj/a.ts', offset: 10, limit: 5 }, theme, '/proj')).toBe(
      '[toolTitle]<b>read</b>[/toolTitle] [accent]a.ts[/accent][dim]:10+5[/dim]',
    );
    expect(formatCall('read', { path: 'a.ts' }, theme, '/proj')).toBe(
      '[toolTitle]<b>read</b>[/toolTitle] [accent]a.ts[/accent]',
    );
    expect(formatCall('bash', { command: 'ls -la', timeout: 30 }, theme, '/proj')).toBe(
      '[toolTitle]<b>$</b>[/toolTitle] [accent]ls -la[/accent][dim] timeout 30s[/dim]',
    );
    expect(formatCall('edit', { path: 'a.ts', edits: [{}, {}] }, theme, '/proj')).toContain('[dim] · 2 edits[/dim]');
    expect(formatCall('write', { path: 'a.ts', content: 'a\nb' }, theme, '/proj')).toContain('[dim] · 2 lines[/dim]');
    expect(formatCall('grep', { pattern: 'foo', path: 'src', glob: '*.ts' }, theme, '/proj')).toBe(
      '[toolTitle]<b>grep</b>[/toolTitle] [accent]foo[/accent][dim] in src[/dim][dim] *.ts[/dim]',
    );
    expect(formatCall('find', { pattern: '*.md' }, theme, '/proj')).toBe(
      '[toolTitle]<b>find</b>[/toolTitle] [accent]*.md[/accent]',
    );
    expect(formatCall('ls', {}, theme, '/proj')).toContain('[accent].[/accent]');
  });

  it('cuts a long bash command to 100 characters', () => {
    const line = formatCall('bash', { command: 'x'.repeat(300) }, theme, '/proj');

    expect(line).toContain(`${'x'.repeat(100)}…`);
    expect(line).not.toContain('x'.repeat(101));
  });

  it('copes with partial arguments', () => {
    expect(formatCall('read', undefined, theme, '/proj')).toContain('…');
  });
});

describe('formatDuration', () => {
  it('scales the unit', () => {
    expect(formatDuration(240)).toBe('240ms');
    expect(formatDuration(1200)).toBe('1.2s');
    expect(formatDuration(125_000)).toBe('2m5s');
  });
});

describe('compact results', () => {
  it('summarises a read', () => {
    const text = Array.from({ length: 200 }, (_, index) => `l${String(index)}`).join('\n');

    expect(result('read', { text })).toBe('[success]200 lines[/success]');
  });

  it('shows the exit code in the error colour', () => {
    const text = 'boom\n\nCommand exited with code 1';

    expect(result('bash', { text }, { isError: true })).toBe('[error]exit 1[/error]');
  });

  it('summarises an edit from the diff', () => {
    const diff = '+ 1 a\n+ 2 b\n+ 3 c\n- 4 d\n 5 e';

    expect(result('edit', { text: 'ok', details: { diff } })).toBe('[success]+3 −1[/success]');
  });

  it('summarises a grep', () => {
    const text = [
      ...Array.from({ length: 9 }, (_, index) => `a.ts:${String(index + 1)}: x`),
      'b.ts:1: x',
      'c.ts:1: x',
      'd.ts:1: x',
    ].join('\n');

    expect(result('grep', { text })).toBe('[success]12 matches in 4 files[/success]');
  });

  it('adds marker tags and hides the blocks when collapsed', () => {
    const text = [
      'out',
      '<rules file="sql.md" applies-to="*.sql">',
      'rule text',
      '</rules>',
      'token [REDACTED:key] and [REDACTED:email]',
    ].join('\n');
    const line = result('ls', { text });

    expect(line).toContain('rules: sql');
    expect(line).toContain('2 redacted');
    expect(line).not.toContain('rule text');
  });

  it('ends with the duration when it is known', () => {
    expect(result('ls', { text: 'a' }, { durationMs: 1200 })).toMatch(/1\.2s\[\/dim\]$/u);
    expect(result('ls', { text: 'a' }, { durationMs: undefined })).not.toContain('ms');
  });

  it('shows a progress word while partial', () => {
    expect(result('bash', { text: '' }, { isPartial: true })).toBe('[muted]running…[/muted]');
    expect(result('read', { text: '' }, { isPartial: true })).toBe('[muted]reading…[/muted]');
  });
});

describe('expanded results', () => {
  it('shows the configured number of lines and the full marker text', () => {
    const text = ['one', 'two', 'three', '<rules file="sql.md" applies-to="*.sql">', 'rule text', '</rules>'].join(
      '\n',
    );
    const output = result('bash', { text }, { expanded: true }, 2);

    expect(output).toContain('one');
    expect(output).toContain('two');
    expect(output).not.toContain('three');
    expect(output).toContain('… 1 more lines');
    expect(output).toContain('rule text');
  });

  it('colours diff lines', () => {
    const output = result('edit', { text: 'ok', details: { diff: '+ 1 a\n- 2 b\n 3 c' } }, { expanded: true });

    expect(output).toContain('[toolDiffAdded]+ 1 a[/toolDiffAdded]');
    expect(output).toContain('[toolDiffRemoved]- 2 b[/toolDiffRemoved]');
  });
});
