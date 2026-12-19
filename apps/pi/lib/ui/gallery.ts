import type { Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { ChoiceDialog } from './choice-dialog.ts';
import { ConfirmDialog } from './confirm-dialog.ts';
import type { ConfirmAnswer } from './confirm-dialog.ts';
import { divider, frame, innerWidth } from './frame.ts';
import { TextInputDialog } from './input-dialog.ts';
import { hintText } from './key-hints.ts';
import { keyValueRows } from './key-value.ts';
import type { KeyValue } from './key-value.ts';
import { fit } from './layout.ts';
import { meter } from './meter.ts';
import { Palette } from './palette.ts';
import { Picker } from './picker.ts';
import { QuestionFlow } from './question-flow.ts';
import type { FlowQuestion } from './question-flow.ts';
import { outcomeText, runColumns } from './run-rows.ts';
import { statusRow } from './status-row.ts';
import { statusMark, styles, usageTone } from './style.ts';
import { table } from './table.ts';
import { activityFrame } from './task-rows.ts';
import type { TaskRow } from './task-rows.ts';
import { TextViewer } from './text-viewer.ts';
import type { TextFormat } from './text-viewer.ts';
import { noticeBlock } from './toast.ts';
import { glyphs } from './tokens.ts';
import { WrappedList } from './wrapped-list.ts';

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
  match: 'substring' | 'fuzzy' = 'substring',
): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) => {
    const component = new Picker({
      title: 'Select a model',
      items,
      match,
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
  format: TextFormat = 'plain',
  typed = '',
): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) => {
    const component = new TextViewer({
      title,
      text,
      format,
      height: rows,
      theme,
      keybindings: keys,
      requestRender: redraw,
      done,
    });
    // Hunk jumps need a layout, so the sample renders once before its keys.
    if (typed.length) {
      component.render(80);
      for (const key of typed) {
        component.handleInput(key);
      }
    }
    return component;
  };
}

const notes = [
  '# Release notes',
  '',
  'The **viewer** now supports `search` and [links](https://example.com).',
  '',
  '- First item',
  '- Second item',
  '',
  '> A quoted line.',
  '',
  '```ts',
  'const answer = 42;',
  '```',
].join('\n');

const routes = [
  'diff --git a/src/routes.ts b/src/routes.ts',
  '--- a/src/routes.ts',
  '+++ b/src/routes.ts',
  ...[1, 40, 80].flatMap((start, hunk) => [
    `@@ -${start},11 +${start},11 @@`,
    ...Array.from({ length: 10 }, (_, index) => ` route page-${hunk}-${index}`),
    `-route old-${hunk}`,
    `+route new-${hunk}`,
  ]),
].join('\n');

const alwaysAnswers: ReadonlyArray<ConfirmAnswer> = [
  { value: 'deny', label: 'Deny' },
  { value: 'once', label: 'Allow once' },
  { value: 'always', label: 'Always allow this command (this session)' },
];

const fileAnswers: ReadonlyArray<ConfirmAnswer> = [
  { value: 'keep', label: 'Keep' },
  { value: 'overwrite', label: 'Overwrite' },
  { value: 'diff', label: 'Show diff' },
];

function permission(
  message: string,
  patch?: string,
  answers?: ReadonlyArray<ConfirmAnswer>,
): Sample['build'] {
  return ({ theme, keys, rows, redraw, done }) =>
    new ConfirmDialog({
      title: patch === undefined ? 'bash' : 'Apply this rename?',
      message,
      patch,
      answers,
      theme,
      keys,
      height: rows,
      done,
      redraw,
    });
}

function runRows(theme: Theme): Array<Array<string>> {
  return [
    ['tool.bash', outcomeText(theme, 'running', 2000), '4.2 s'],
    ['model.request.claude-sonnet', outcomeText(theme, 'ok'), '12.3 s'],
    ['tool.read', outcomeText(theme, 'cancelled'), '0.1 s'],
    ['tool.edit', outcomeText(theme, 'error'), '210 ms'],
    ['subagent.reviewer', outcomeText(theme, 'not_executed'), '0 ms'],
  ];
}

function detailRows(theme: Theme): Array<KeyValue> {
  const dot = glyphs().dot;
  return [
    { key: 'status', value: outcomeText(theme, 'ok') },
    { key: 'duration', value: '12.3 s' },
    {
      key: 'tokens',
      value: `in 4.1K ${dot} out 1.2K ${dot} cache read 3K ${dot} cache write 0`,
    },
  ];
}

const clock = 100_000;

const subagents: ReadonlyArray<TaskRow> = [
  { name: 'reviewer', started: clock - 4000, status: 'running' },
  { name: 'verifier', started: clock - 2000, status: 'running' },
  {
    name: 'explorer',
    started: clock - 12_000,
    finished: clock - 500,
    status: 'done',
  },
  {
    name: 'critic',
    started: clock - 5000,
    finished: clock - 2000,
    status: 'failed',
  },
  {
    name: 'historian',
    started: clock - 3000,
    finished: clock - 1000,
    status: 'cancelled',
  },
  {
    name: 'investigator',
    started: clock - 9000,
    finished: clock - 100,
    status: 'done',
  },
];

function activitySample(tasks: ReadonlyArray<TaskRow>): Sample['build'] {
  return still((width, { theme }) => activityFrame(theme, width, tasks, clock));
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
  options: { checked?: boolean; empty?: boolean } = {},
): Sample['build'] {
  return still((width, { theme }) => {
    const list = new WrappedList();
    list.select(1);
    const result = list.render(
      theme,
      innerWidth(width),
      models.map(({ label, description }, index) => ({
        label,
        description,
        ...(options.checked ? { checked: index === 1 } : null),
      })),
      8,
    );
    return frame(
      theme,
      width,
      options.empty ? [styles(theme).meta('No matching items.')] : result.lines,
      {
        title: 'Models',
        scroll: { first: 0, ...result.scroll },
      },
    );
  });
}

const flowQuestions: ReadonlyArray<FlowQuestion> = [
  {
    question: 'Which layout should the command palette use?',
    options: ['Centred with preview', 'Compact floating list', 'Bottom panel'],
  },
  {
    question: 'Which checks should run before the commit?',
    options: ['Typecheck', 'Tests', 'Lint'],
  },
];

// Each answer is given after a render, since a choice ignores Enter until its row has been drawn.
function flow(answers: number): Sample['build'] {
  return ({ theme, keys, tui, rows, redraw, done }) => {
    const component = new QuestionFlow({
      questions: flowQuestions,
      theme,
      keys,
      tui,
      height: rows,
      redraw,
      done,
    });
    for (let index = 0; index < answers; index++) {
      component.render(60);
      component.handleInput('\r');
    }
    return component;
  };
}

export const samples: ReadonlyArray<Sample> = [
  {
    name: 'Overview',
    state: 'Default',
    build: still((width, { theme, keys }) => {
      const s = styles(theme);
      const g = glyphs();
      const inner = innerWidth(width);
      const list = new WrappedList();
      list.select(1);
      const result = list.render(
        theme,
        inner,
        [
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
        4,
      );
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
          ...result.lines,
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
          scroll: { first: 6, ...result.scroll },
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
  {
    name: 'Status',
    state: 'All states',
    build: still((width, { theme }) =>
      (
        [
          'running',
          'done',
          'failed',
          'cancelled',
          'skipped',
          'incomplete',
        ] as const
      ).map((status) => fit(`${statusMark(theme, status)} ${status}`, width)),
    ),
  },
  {
    name: 'Status',
    state: 'Running at fixed times',
    build: still((width, { theme }) =>
      [0, 1000, 2000, 3000, 4000].map((at) =>
        fit(`${statusMark(theme, 'running', at)} ${at} ms`, width),
      ),
    ),
  },
  {
    name: 'Table',
    state: 'Default',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        table(theme, innerWidth(width), runColumns, runRows(theme)),
        { title: 'Runs' },
      ),
    ),
  },
  {
    name: 'Table',
    state: 'Selected',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        table(theme, innerWidth(width), runColumns, runRows(theme), {
          selected: 1,
        }),
        { title: 'Runs' },
      ),
    ),
  },
  {
    name: 'Table',
    state: 'Narrow',
    build: still((width, { theme }) =>
      table(theme, Math.min(width, 24), runColumns, runRows(theme), {
        selected: 0,
      }),
    ),
  },
  {
    name: 'Table',
    state: 'Empty',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        table(theme, innerWidth(width), runColumns, [], {
          empty: 'No operations observed yet.',
        }),
        { title: 'Runs' },
      ),
    ),
  },
  {
    name: 'Details',
    state: 'Key-value',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        keyValueRows(theme, innerWidth(width), detailRows(theme)),
        { title: 'model.request.claude-sonnet' },
      ),
    ),
  },
  {
    name: 'Details',
    state: 'Long value',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        keyValueRows(theme, innerWidth(width), [
          {
            key: 'operation',
            value:
              'model.request.claude-sonnet with a long label that has to wrap under the value column',
          },
          ...detailRows(theme),
        ]),
        { title: 'Details' },
      ),
    ),
  },
  {
    name: 'Details',
    state: 'Narrow',
    build: still((width, { theme }) =>
      keyValueRows(theme, Math.min(width, 10), detailRows(theme)),
    ),
  },
  {
    name: 'Runs',
    state: 'List',
    build: still((width, { theme }) =>
      frame(
        theme,
        width,
        table(theme, innerWidth(width), runColumns, runRows(theme), {
          selected: 0,
        }),
        {
          title: 'Runs',
          badge: `1 running ${glyphs().dot} 4 recent ${glyphs().dot} 0 discarded`,
          scroll: { first: 1, rows: 5, offset: 0, total: 5 },
        },
      ),
    ),
  },
  {
    name: 'Activity',
    state: 'Running',
    build: activitySample(subagents.slice(0, 2)),
  },
  {
    name: 'Activity',
    state: 'Mixed',
    build: activitySample(subagents.slice(0, 4)),
  },
  { name: 'Activity', state: 'Overflow', build: activitySample(subagents) },
  { name: 'List', state: 'Default', build: listSample() },
  { name: 'List', state: 'Checked', build: listSample({ checked: true }) },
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
  { name: 'Question flow', state: 'First question', build: flow(0) },
  { name: 'Question flow', state: 'Second question', build: flow(1) },
  { name: 'Question flow', state: 'Review', build: flow(2) },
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
    name: 'Permission',
    state: 'Always',
    build: permission(
      'Delete files or directories.\n"rm -rf build"',
      undefined,
      alwaysAnswers,
    ),
  },
  {
    name: 'Permission',
    state: 'Custom answers',
    build: permission('lib/ui/frame.ts exists.', undefined, fileAnswers),
  },
  {
    name: 'Permission',
    state: 'Always paged',
    build: permission(
      Array.from(
        { length: 80 },
        (_, index) => `echo "step ${index + 1}" >> build.log`,
      ).join('\n'),
      undefined,
      alwaysAnswers,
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
  {
    name: 'Picker',
    state: 'Fuzzy',
    build: picker(models, 'sonet', 'fuzzy'),
  },
  {
    name: 'Picker',
    state: 'Fuzzy multi-token',
    build: picker(models, 'cl fast', 'fuzzy'),
  },
  {
    name: 'Picker',
    state: 'Fuzzy value-only match',
    build: picker(
      [
        ...models,
        { value: 'gpt-5-mini', label: 'Small model', description: 'Cheapest' },
      ],
      'gpt',
      'fuzzy',
    ),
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
  {
    name: 'Text viewer',
    state: 'Search active',
    build: viewer('Report', report, 'plain', '/wrap\r'),
  },
  {
    name: 'Text viewer',
    state: 'Search no matches',
    build: viewer('Report', report, 'plain', '/zzz\r'),
  },
  {
    name: 'Text viewer',
    state: 'Diff search',
    build: viewer('staged: src/config.ts', diff, 'diff', '/port\r'),
  },
  {
    name: 'Text viewer',
    state: 'Markdown',
    unicode: true,
    build: viewer('Release notes', notes, 'markdown'),
  },
  {
    name: 'Text viewer',
    state: 'Markdown search',
    unicode: true,
    build: viewer('Release notes', notes, 'markdown', '/item\r'),
  },
  {
    name: 'Text viewer',
    state: 'Diff hunk 2 of 3',
    build: viewer('staged: src/routes.ts', routes, 'diff', ']]'),
  },
  {
    name: 'Text viewer',
    state: 'Search typing',
    build: viewer('Report', report, 'plain', '/wra'),
  },
  {
    name: 'Text viewer',
    state: 'Key help',
    build: viewer('Report', report, 'plain', '?'),
  },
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
