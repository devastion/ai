import { compareReports } from '@devastion/evals/analysis';
import { repositorySkills } from '@devastion/evals/fixtures';
import { liveOptions } from '@devastion/evals/options';
import { readReport, recentReports } from '@devastion/evals/report';
import { runWorker } from '@devastion/evals/workbench';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../../../apps/pi/lib/completions.ts';
import { choose } from '../../../apps/pi/lib/ui/choose.ts';
import {
  displayLabel,
  inspectPick,
  inspectText,
  statusRow,
} from '../../../apps/pi/lib/ui/index.ts';
import { inputDialog } from '../../../apps/pi/lib/ui/input-dialog.ts';
import { hintText } from '../../../apps/pi/lib/ui/key-hints.ts';
import { fit } from '../../../apps/pi/lib/ui/layout.ts';
import { statusMark } from '../../../apps/pi/lib/ui/style.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

async function browseReport(ctx: ExtensionCommandContext, reportId?: string) {
  const selected =
    reportId ??
    (await inspectPick(
      ctx,
      'Recent evaluation reports',
      recentReports().map(({ id, date }) => ({
        value: id,
        label: id,
        description: date.toLocaleString(),
      })),
    ));
  if (!selected) {
    return;
  }
  const { data } = readReport(selected);
  const lines = [
    `${data.command} · ${displayLabel(data.model).slice(0, 120)} · ${data.status}`,
    `Started: ${new Date(data.startedAt).toLocaleString()}`,
    `${data.sections.length} recorded sections`,
    '',
    ...data.summary
      .slice(0, 50)
      .map((summary) => displayLabel(summary.slice(0, 2000))),
  ];
  if (data.summary.length > 50) {
    lines.push('[More summary lines in the saved report.]');
  }
  if (
    data.command === 'improve' &&
    data.status === 'complete' &&
    data.sections[0]?.summary[0]
  ) {
    lines.push(
      '',
      'Recommended description (review only)',
      displayLabel(data.sections[0].summary[0].slice(0, 1024)),
    );
  }
  await inspectText(ctx, `Evaluation ${selected}`, lines.join('\n'));
}

async function planEvaluation(
  ctx: ExtensionCommandContext,
  mode: 'triggers' | 'compare' | 'probe',
  signal: AbortSignal,
  skill?: string,
  component?: string,
) {
  const skills = repositorySkills();
  if (skill && !skills.some(({ name }) => name === skill)) {
    throw new Error('Unknown repository skill.');
  }
  const target =
    skill ??
    (await inspectPick(ctx, 'Repository skills', [
      ...skills.map(({ name }) => ({
        value: name,
        label: displayLabel(name),
      })),
      ...(mode === 'probe' ? [] : [{ value: '--all', label: 'All skills' }]),
    ]));
  if (!target || signal.aborted) {
    return undefined;
  }
  if (mode === 'probe' && !component) {
    component = await inspectPick(ctx, 'Probe a component', [
      {
        value: 'instructions',
        label:
          'Compare full instructions with the description alone, keeping references available',
      },
      {
        value: 'references',
        label: 'Compare answers with and without access to references',
      },
      {
        value: 'description',
        label:
          'Propose and test routing descriptions on training and held-out queries',
      },
    ]);
    if (!component || signal.aborted) {
      return undefined;
    }
  }
  const model = (
    await inputDialog(
      ctx,
      'Built-in model (provider/id; not router/auto)',
      '',
      signal,
    )
  )?.trim();
  if (!model || signal.aborted) {
    return undefined;
  }
  const command =
    mode === 'triggers'
      ? 'triggers'
      : component === 'description'
        ? 'improve'
        : 'run';
  let repetitions: string | undefined;
  if (command !== 'run') {
    const input = await inputDialog(
      ctx,
      'Repetitions per query (1–25, blank uses configured default)',
      '',
      signal,
    );
    if (input === undefined || signal.aborted) {
      return undefined;
    }
    repetitions = input.trim() || undefined;
  }
  const options = liveOptions(command, {
    skill: target === '--all' ? undefined : target,
    all: target === '--all',
    model,
    repetitions,
    component: command === 'run' ? component : undefined,
  });
  const { builtinModels } = await import('@earendil-works/pi-ai/providers/all');
  const separator = model.indexOf('/');
  if (
    !builtinModels().getModel(
      model.slice(0, separator),
      model.slice(separator + 1),
    )
  ) {
    throw new Error(
      'Choose a built-in provider and model listed in the offline catalog.',
    );
  }
  const option = command === 'run' ? component : repetitions;
  const args = [command, target, model, ...(option ? [option] : [])];
  const [{ prepareRun }, { limits }] = await Promise.all([
    import('@devastion/evals/live'),
    import('@devastion/evals/runner'),
  ]);
  const { planned, plan, budget, approval } = prepareRun(options);
  const data =
    command === 'run'
      ? 'Solver: case prompts, supplied skill instructions, and permitted fixture content. Grader: task, expectations, and both answers.'
      : command === 'improve'
        ? `Solver: trigger queries, all descriptions and permitted fixture reads. Optimizer: target skill, training failures and prior proposals. Up to ${plan.optimizer} iterations, held-out comparison, no source changes.`
        : 'Solver: trigger queries, all repository skill descriptions, and any allowed skill or fixture reads.';
  const confirmed = await choose(
    ctx,
    [
      'Send evaluation data to the selected provider?',
      ...(component ? [`Probe ${target} · ${component}`] : []),
      `${options.suites.length} skill(s), ${planned} case(s)`,
      budget.trimEnd(),
      `Up to ${limits.outputTokens} output tokens per turn and ${limits.timeoutMs / 1000}s per session.`,
      data,
      'Provider usage may incur charges. Reports can contain prompts and answers.',
    ].join('\n'),
    ['Do not run', 'Approve live evaluation'],
    { signal },
  );
  if (
    confirmed.kind !== 'choice' ||
    confirmed.values[0] !== 1 ||
    signal.aborted
  ) {
    return undefined;
  }
  return {
    args,
    approval,
    timeoutMs:
      (plan.solver + plan.grader + plan.optimizer + 3) * limits.timeoutMs,
  };
}

function runWithProgress(
  ctx: ExtensionCommandContext,
  run: NonNullable<Awaited<ReturnType<typeof planEvaluation>>>,
  controller: AbortController,
) {
  return ctx.ui.custom<Awaited<ReturnType<typeof runWorker>>>(
    (tui, theme, keybindings, done) => {
      const { signal } = controller;
      const cancel = keybindings.getKeys('tui.select.cancel').length
        ? 'tui.select.cancel'
        : 'tui.select.confirm';
      const hints = (width: number) =>
        fit(
          hintText(
            keybindings,
            [{ binding: cancel, action: 'cancel evaluation' }],
            width,
            theme,
          ),
          width,
        );
      let phase = 'Starting evaluation';
      async function start() {
        const result = await runWorker(run.args, run.approval, {
          signal,
          timeoutMs: run.timeoutMs,
          progress: (text) => {
            phase = displayLabel(text);
            tui.requestRender();
          },
        }).catch(() => ({
          id: undefined,
          status: 'incomplete' as const,
          failure: 'Could not start the evaluation worker.',
        }));
        done(result);
      }
      void start();
      return {
        capturesViewportInput: true,
        invalidate() {},
        render(width: number) {
          const mark = statusMark(theme, 'running');
          const row = statusRow(width, [
            {
              text: `${mark} ${signal.aborted ? 'Cancelling evaluation…' : phase}`,
              compact: `${mark} ${signal.aborted ? 'Stopping…' : 'Running…'}`,
              priority: 1,
            },
          ]);
          return [...row, ...(signal.aborted ? [] : [hints(width)])];
        },
        handleInput(data: string) {
          if (keybindings.matches(data, cancel)) {
            controller.abort();
            tui.requestRender();
          }
        },
      };
    },
  );
}

export default function evals(pi: ExtensionAPI): void {
  let active: { controller: AbortController; closing: boolean } | undefined;
  pi.on('session_shutdown', () => {
    if (!active) {
      return;
    }
    active.closing = true;
    active.controller.abort();
  });
  pi.registerCommand('evals', {
    description:
      'Browse or compare reports, probe a skill component or evaluate skill selection',
    getArgumentCompletions: completeArgs((args) => {
      if (!args.length) {
        return ['report', 'compare', 'triggers', 'probe'];
      }
      if (args[0] === 'probe') {
        if (args.length === 1) {
          return repositorySkills().map(({ name }) => name);
        }
        if (args.length === 2) {
          return ['--component'];
        }
        if (args[1] === '--component') {
          return ['description', 'instructions', 'references'];
        }
      }
      if (args[0] === 'report') {
        return recentReports().map(({ id }) => id);
      }
      if (args[0] === 'compare') {
        return recentReports().map(({ id }) => id);
      }
      return [];
    }),
    async handler(args, ctx) {
      if (ctx.mode !== 'tui' || !ctx.hasUI) {
        const hint =
          '/evals requires the Pi TUI. Use the standalone `pnpm run evals` CLI.';
        if (ctx.hasUI) {
          toast(ctx, hint, 'info');
        } else {
          process.stderr.write(`${hint}\n`);
        }
        return;
      }
      if (active) {
        toast(ctx, '/evals is already open.', 'warning');
        return;
      }
      const [action, id, option, component, ...extra] = args
        .trim()
        .split(/\s+/);
      const valid =
        action === 'probe'
          ? !option ||
            (option === '--component' &&
              ['description', 'instructions', 'references'].includes(
                component ?? '',
              ))
          : action === 'compare'
            ? !component && Boolean(id) === Boolean(option)
            : action === 'report'
              ? !option
              : (!action || action === 'triggers') && !id;
      if (extra.length || !valid) {
        toast(
          ctx,
          'Usage: /evals [report [run-id] | compare [baseline candidate] | triggers | probe [skill [--component description|instructions|references]]]',
          'warning',
        );
        return;
      }
      const controller = new AbortController();
      active = { controller, closing: false };
      const { signal } = controller;
      try {
        const mode =
          action ||
          (await inspectPick(ctx, 'Skill evaluations', [
            { value: 'report', label: 'Browse saved reports offline' },
            { value: 'probe', label: 'Probe a skill component' },
            {
              value: 'compare',
              label: 'Compare answers with and without a skill',
            },
            { value: 'triggers', label: 'Measure automatic skill selection' },
          ]));
        if (signal.aborted) {
          return;
        }
        if (mode === 'report') {
          try {
            await browseReport(ctx, id);
          } catch {
            toast(
              ctx,
              'The saved evaluation report is missing, redirected, or invalid.',
              'warning',
            );
          }
        } else if (mode === 'compare' && id && option) {
          const output = compareReports(
            readReport(id).data,
            readReport(option).data,
          );
          await inspectText(ctx, 'Compare saved evaluations', output);
        } else if (
          mode === 'compare' ||
          mode === 'triggers' ||
          mode === 'probe'
        ) {
          const run = await planEvaluation(ctx, mode, signal, id, component);
          if (!run) {
            return;
          }
          const {
            id: report,
            status,
            failure,
          } = await runWithProgress(ctx, run, controller);
          if (!active.closing) {
            toast(
              ctx,
              [
                `Evaluation ${status}.`,
                report
                  ? `Open with /evals report ${report}`
                  : 'No saved report could be confirmed.',
                failure,
              ]
                .filter(Boolean)
                .join('\n'),
              status === 'complete' ? 'info' : 'warning',
            );
          }
        }
      } catch (error) {
        if (!signal.aborted) {
          toast(
            ctx,
            error instanceof Error
              ? displayLabel(error.message).slice(0, 360)
              : 'Evaluation setup failed.',
            'warning',
          );
        }
      } finally {
        active = undefined;
      }
    },
  });
}
