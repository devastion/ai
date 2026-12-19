import type { Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { ChoiceDialog } from './choice-dialog.ts';
import { ConfirmDialog } from './confirm-dialog.ts';
import { divider, frame, innerWidth } from './frame.ts';
import { TextInputDialog } from './input-dialog.ts';
import { hintText } from './key-hints.ts';
import { fit } from './layout.ts';
import { listRows } from './list.ts';
import { meter } from './meter.ts';
import { Palette } from './palette.ts';
import { Picker } from './picker.ts';
import { statusRow } from './status-row.ts';
import { statusMark, styles, usageTone } from './style.ts';
import { TextViewer } from './text-viewer.ts';
import { noticeBlock } from './toast.ts';
import { glyphs } from './tokens.ts';

interface SampleEnv {
  theme: Theme;
  keys: KeybindingsManager;
  tui: TUI;

  rows: () => number;
  redraw: () => void;

  done: () => void;
}

export interface Sample {
  name: string;
  state: string;

  unicode?: boolean;
  build(env: SampleEnv): Component;
}

function still(
  render: (width: number, env: SampleEnv) => ReadonlyArray<string>,
): Sample['build'] {
  return (env) => ({
    render: (width) => render(width, env),
    invalidate() {},
  });
}

const models = [
  { value: 'sonnet', label: 'Claude Sonnet', description: 'Balanced' },
  { value: 'opus', label: 'Claude Opus', description: 'Most capable' },
  { value: 'haiku', label: 'Claude Haiku', description: 'Fastest' },
];

const commands = [
  {
    name: 'vim',
    description: 'Open the Vim transcript reader',
    source: 'extension',
    path: '/workspace/agent/extensions/editor/index.ts',
    text: 'vim Open the Vim transcript reader extension',
  },
  {
    name: 'palette',
    description: 'Search and insert commands, prompts and skills',
    source: 'extension',
    path: '/workspace/agent/extensions/commands.ts',
    text: 'palette Search and insert commands, prompts and skills extension',
  },
  {
    name: 'review',
    description: 'Review the current diff for defects before it is committed',
    source: 'prompt',
    path: '/workspace/agent/packages/git/prompts/review.md',
    text: 'review Review the current diff prompt',
  },
  {
    name: 'unslop',
    description: 'Remove AI writing patterns from a draft',
    source: 'skill',
    path: '/workspace/agent/packages/writing/skills/unslop/SKILL.md',
    text: 'unslop Remove AI writing patterns skill',
  },
];

const diff = [
  'diff --git a/src/config.ts b/src/config.ts',
  '--- a/src/config.ts',
  '+++ b/src/config.ts',
  '@@ -1,3 +1,3 @@',
  ' export const host = "localhost";',
  '-export const port = 3000;',
  '+export const port = Number(process.env.PORT ?? 3000);',
].join('\n');

const migration = [
  'diff --git a/db/schema.sql b/db/schema.sql',
  '--- a/db/schema.sql',
  '+++ b/db/schema.sql',
  '@@ -9,4 +9,3 @@ CREATE TABLE users (',
  '   id INTEGER PRIMARY KEY,',
  '--- The address people sign in with',
  '-  mail TEXT NOT NULL,',
  '+  email TEXT NOT NULL UNIQUE,',
  '   created_at INTEGER',
].join('\n');

const report = Array.from(
  { length: 60 },
  (_, index) =>
    `${String(index + 1).padStart(2)}  ${index % 7 === 0 ? 'A long line that has to wrap once the viewer is narrower than the text it shows.' : 'A line of the report.'}`,
).join('\n');

function question(
  title: string,
  choices: ReadonlyArray<string>,
  options: { multiple?: boolean; freeform?: boolean } = {},
): Sample['build'] {
  return ({ theme, keys, tui, rows, redraw, done }) =>
    new ChoiceDialog({
      title,
      choices,
      multiple: options.multiple ?? false,
      freeform: options.freeform ?? false,
      theme,
      keys,
      height: rows,
      done,
      redraw,
      tui,
    });
}

function picker(
  items: ReadonlyArray<{ value: string; label: string; description?: string }>,
  typed = '',
): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) => {
    const component = new Picker({
      title: 'Select a model',
      items,
      keybindings: keys,
      theme,
      height: rows,
      requestRender: redraw,
      done,
    });
    for (const character of typed) {
      component.handleInput(character);
    }
    return component;
  };
}

function palette(typed = ''): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) => {
    const component = new Palette({
      items: commands,
      keybindings: keys,
      theme,
      height: rows,
      requestRender: redraw,
      done,
    });
    for (const character of typed) {
      component.handleInput(character);
    }
    return component;
  };
}

function viewer(
  title: string,
  text: string,
  format: 'plain' | 'diff' = 'plain',
): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) =>
    new TextViewer({
      title,
      text,
      format,
      height: rows,
      theme,
      keybindings: keys,
      requestRender: redraw,
      done,
    });
}

function permission(message: string, patch?: string): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) =>
    new ConfirmDialog({
      title: patch === undefined ? 'bash' : 'Apply this rename?',
      message,
      patch,
      theme,
      keys,
      height: rows,
      done,
      redraw,
    });
}

const usage = [12.5, 78, 96.4];

function meters(theme: Theme, width: number): Array<string> {
  const s = styles(theme);
  const g = glyphs();
  return usage.map((percent) => {
    const tone = usageTone(percent);
    const label = s.tone(
      tone,
      `${g.icon.context}${percent.toFixed(1).padStart(4)}%`,
    );
    return fit(
      `${label}  ${meter(20, percent / 100, (text, on) => s.tone(on ? tone : 'dim', text))}`,
      width,
    );
  });
}

function listSample(
  options: { checked?: boolean; stacked?: boolean; empty?: boolean } = {},
): Sample['build'] {
  return still((width, { theme }) =>
    frame(
      theme,
      width,
      listRows(theme, innerWidth(width), {
        items: options.empty
          ? []
          : models.map(({ label, description }, index) => ({
              label,
              description,
              ...(options.checked ? { checked: index === 1 } : null),
            })),
        selected: 1,
        offset: 0,
        rows: 8,
        ...(options.stacked ? { stacked: true } : null),
        empty: 'No matching items',
      }),
      { title: 'Models' },
    ),
  );
}

export const samples: ReadonlyArray<Sample> = [
  {
    name: 'Overview',
    state: 'Default',
    build: still((width, { theme, keys }) => {
      const s = styles(theme);
      const g = glyphs();
      const inner = innerWidth(width);
      return frame(
        theme,
        width,
        [
          s.strong('Identity') +
            s.chrome(` ${g.dot} `) +
            s.title('Primary') +
            s.chrome(` ${g.dot} `) +
            s.meta('Secondary facts') +
            s.chrome(` ${g.dot} `) +
            s.tone('warning', 'Warning'),
          divider,
          ...meters(theme, inner),
          divider,
          ...listRows(theme, inner, {
            items: [
              {
                mark: statusMark(theme, 'done'),
                label: 'explorer',
                description: '8.2 s',
              },
              {
                mark: statusMark(theme, 'running'),
                label: 'reviewer',
                description: '21.4 s',
              },
              {
                mark: statusMark(theme, 'failed'),
                label: 'investigator',
                description: '14.1 s',
              },
            ],
            selected: 1,
            offset: 0,
            rows: 3,
          }),
        ],
        {
          title: 'Design language',
          badge: '2 / 3',
          footer: (room) =>
            hintText(
              keys,
              [
                {
                  binding: ['tui.select.up', 'tui.select.down'],
                  action: 'move',
                },
                { binding: 'tui.select.confirm', action: 'select' },
                { binding: 'tui.select.cancel', action: 'close' },
              ],
              room,
              theme,
            ),
          scroll: { first: 6, rows: 3, offset: 3, total: 9 },
        },
      );
    }),
  },
  {
    name: 'Frame',
    state: 'Box',
    build: still((width, { theme }) =>
      frame(theme, width, ['A titled box.', divider, 'With a divider.'], {
        title: 'Title',
        badge: 'badge',
        footer: styles(theme).meta('footer'),
      }),
    ),
  },
  {
    name: 'Frame',
    state: 'Centred',
    build: still((width, { theme }) =>
      frame(theme, width, ['Centred content', 'in an untitled box'], {
        align: 'center',
      }),
    ),
  },
  {
    name: 'Frame',
    state: 'Bracket',
    build: still((width, { theme }) =>
      frame(theme, width, ['First row', 'Last row'], { variant: 'bracket' }),
    ),
  },
  {
    name: 'Frame',
    state: 'Long labels',
    unicode: true,
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        [
          'A deliberately long row that has to be cut before it reaches the border of the frame.',
          'Wide characters: 漢字かな交じり文 and an emoji 👩‍👩‍👧‍👦.',
        ],
        {
          title:
            'A title that is far too long for the top border of this frame',
          badge: '12 / 34',
        },
      ),
    ),
  },
  {
    name: 'Meter',
    state: 'Levels',
    build: still((width, { theme }) => meters(theme, width)),
  },
  {
    name: 'Key hints',
    state: 'Default',
    build: still((width, { theme, keys }) => [
      fit(
        hintText(
          keys,
          [
            { text: 'type to filter' },
            { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
            { key: 'tab', action: 'preview' },
            { binding: 'tui.select.confirm', action: 'select', priority: 2 },
            { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
          ],
          width,
          theme,
        ),
        width,
      ),
    ]),
  },
  {
    name: 'Status row',
    state: 'Default',
    build: still((width) => [
      ...statusRow(width, [
        { text: 'Vim transcript', compact: 'Vim', priority: 2 },
        { text: 'NORMAL', priority: 3 },
        { text: '12 blocks', priority: 1 },
        { text: 'folded 3' },
      ]),
    ]),
  },
  { name: 'List', state: 'Default', build: listSample() },
  { name: 'List', state: 'Checked', build: listSample({ checked: true }) },
  { name: 'List', state: 'Stacked', build: listSample({ stacked: true }) },
  { name: 'List', state: 'Empty', build: listSample({ empty: true }) },
  {
    name: 'Question',
    state: 'Default',
    build: question('Which layout should the command palette use?', [
      'Centred with preview',
      'Compact floating list',
      'Bottom panel',
    ]),
  },
  {
    name: 'Question',
    state: 'Multiple',
    build: question(
      'Which checks should run before the commit?',
      ['Typecheck', 'Tests', 'Lint'],
      { multiple: true, freeform: true },
    ),
  },
  {
    name: 'Question',
    state: 'Many choices',
    build: question(
      'Pick a prompt',
      Array.from({ length: 40 }, (_, index) => `prompt ${index + 1}`),
    ),
  },
  {
    name: 'Question',
    state: 'Long choices',
    build: question('Choose an implementation', [
      'Keep the current interface and wrap every option so all details remain available at narrow widths.',
      'Replace the component with a shared editor that supports multiline answers and scrolling.',
      'Ship the current interface without changes.',
    ]),
  },
  {
    name: 'Question',
    state: 'Long question',
    build: question(
      'The migration can either backfill the new column in one transaction, which is simple but locks the table, or in batches, which is slower to write but keeps the service available. Which should it do?',
      ['One transaction', 'Batches'],
    ),
  },
  {
    name: 'Permission',
    state: 'Default',
    build: permission('$ pnpm install\n\nRuns in /workspace.'),
  },
  {
    name: 'Permission',
    state: 'With a patch',
    build: permission('1 literal match in src/config.ts.', diff),
  },
  {
    name: 'Permission',
    state: 'Paged',
    build: permission(
      Array.from(
        { length: 80 },
        (_, index) => `echo "step ${index + 1}" >> build.log`,
      ).join('\n'),
    ),
  },
  {
    name: 'Input',
    state: 'Multiline',
    build: ({ theme, keys, tui, rows, redraw, done }) =>
      new TextInputDialog({
        title: 'What would you like to plan?',
        initial:
          'Improve the overlay so long questions and choices remain readable.',
        theme,
        keys,
        tui,
        height: rows,
        redraw,
        multiline: true,
        done,
      }),
  },
  {
    name: 'Input',
    state: 'Empty',
    build: ({ theme, keys, done }) =>
      new TextInputDialog({ title: 'Name this evaluation', theme, keys, done }),
  },
  {
    name: 'Input',
    state: 'Filled',
    build: ({ theme, keys, done }) =>
      new TextInputDialog({
        title: 'Name this evaluation',
        initial: 'router-baseline',
        theme,
        keys,
        done,
      }),
  },
  { name: 'Picker', state: 'Default', build: picker(models) },
  { name: 'Picker', state: 'Filtered', build: picker(models, 'op') },
  { name: 'Picker', state: 'No matches', build: picker(models, 'zzz') },
  {
    name: 'Picker',
    state: 'Long descriptions',
    build: picker([
      {
        value: 'first',
        label: 'First option',
        description:
          'This complete description should wrap over multiple lines and remain visible.',
      },
      {
        value: 'second',
        label: 'Second option',
        description:
          'A second lengthy description for checking keyboard navigation after wrapping.',
      },
    ]),
  },
  {
    name: 'Picker',
    state: 'Long labels',
    unicode: true,
    build: picker([
      {
        value: 'long',
        label:
          'feature/a-very-long-branch-name-that-must-be-shortened-somewhere',
        description: 'A description that is also much too long to be shown',
      },
      { value: 'wide', label: '漢字かな交じり文', description: '全角の説明' },
    ]),
  },
  { name: 'Palette', state: 'Default', build: palette() },
  { name: 'Palette', state: 'No results', build: palette('zzz') },
  {
    name: 'Text viewer',
    state: 'Report',
    build: viewer('Report', report),
  },
  {
    name: 'Text viewer',
    state: 'Diff',
    build: viewer('staged: src/config.ts', diff, 'diff'),
  },
  {
    name: 'Text viewer',
    state: 'Diff with a removed comment',
    build: viewer('staged: db/schema.sql', migration, 'diff'),
  },
  { name: 'Text viewer', state: 'Empty', build: viewer('Report', '') },
  ...(['info', 'warning', 'error'] as const).map((level): Sample => ({
    name: 'Notice',
    state: level[0]?.toUpperCase() + level.slice(1),
    build: still((width, { theme, rows }) =>
      noticeBlock(
        theme,
        Math.min(width, 44),
        {
          level,
          message: {
            info: 'Copied to clipboard.',
            warning: 'Select a model before using /btw.',
            error:
              'Could not load the requested data. Run /doctor for details.',
          }[level],
        },
        rows(),
      ),
    ),
  })),
];
