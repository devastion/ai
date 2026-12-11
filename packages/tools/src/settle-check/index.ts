import { existsSync } from 'node:fs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { CheckerName, ToolsOptions } from '../config.ts';
import { CHECKERS } from '../config.ts';
import { runCheckers } from '../diagnostics/check.ts';
import { mergeDuplicates } from '../diagnostics/merge.ts';
import { formatReport } from '../diagnostics/format.ts';
import { normalizePath } from '../diagnostics/targets.ts';
import type { LspCheck } from '../lsp/check.ts';
import { runTests } from '../run-tests/index.ts';
import { createSettleCheck } from './controller.ts';
import type { CheckOutcome } from './controller.ts';

const MESSAGE_TYPE = 'settle-check';

function isChecker(name: string): name is CheckerName {
  return CHECKERS.some((checker) => checker === name);
}

async function check(
  cwd: string,
  options: ToolsOptions,
  files: ReadonlyArray<string>,
  skip: ReadonlySet<string>,
  signal: AbortSignal | undefined,
  lsp: LspCheck | undefined,
): Promise<CheckOutcome> {
  const targets = files.filter((file) => existsSync(file));
  if (targets.length === 0) {
    return { errors: 0, report: '', missing: [], cancelled: false };
  }
  const runs = [
    ...(await runCheckers({
      cwd,
      targets,
      options: options.diagnostics,
      wanted: undefined,
      skip: new Set([...skip].filter(isChecker)),
      trusted: true,
      signal,
    })),
    ...((await lsp?.(targets, skip, signal)) ?? []),
  ];
  const ran = runs.filter((run) => run.status !== 'missing');
  const errors = mergeDuplicates(
    ran.flatMap((run) => run.diagnostics).filter((d) => d.severity === 'error'),
  );
  const parts =
    errors.length > 0
      ? [
          formatReport({
            cwd,
            targets,
            runs: ran,
            diagnostics: errors,
            maxItems: options.diagnostics.maxItems,
          }),
        ]
      : [];
  let failures = 0;
  if (options.settle_check.tests && signal?.aborted !== true) {
    const tests = await runTests({
      cwd,
      paths: [],
      tests: [],
      runner: options.run_tests.runner,
      changed: () => Promise.resolve(targets),
      options: options.run_tests,
      signal,
    });
    if (tests.reported && tests.details.failed > 0) {
      failures = tests.details.failed;
      parts.push(tests.text);
    }
  }
  return {
    errors: errors.length + failures,
    report: parts.join('\n'),
    missing: runs.flatMap((run) =>
      run.status === 'missing' ? [run.name] : [],
    ),
    cancelled: signal?.aborted === true,
  };
}

export function registerSettleCheck(
  pi: ExtensionAPI,
  options: () => ToolsOptions,
  lsp: LspCheck | undefined,
): void {
  let cwd = '';
  const settle = createSettleCheck({
    maxAttempts: () => options().settle_check.maxAttempts,
    check: (files, skip, signal) =>
      check(cwd, options(), files, skip, signal, lsp),
  });

  pi.on('session_start', () => {
    settle.reset();
  });
  pi.on('before_agent_start', (event) => {
    if (event.messageType === 'user') {
      settle.promptStarted();
    }
    return undefined;
  });
  pi.on('tool_result', (event, ctx) => {
    if (
      (event.toolName !== 'write' && event.toolName !== 'edit') ||
      event.isError
    ) {
      return undefined;
    }
    const path: unknown = event.input.path;
    if (typeof path === 'string') {
      settle.changed(normalizePath(path, ctx.cwd));
    }
    return undefined;
  });
  pi.on('agent_before_settle', async (event, ctx) => {
    if (event.outcome !== 'completed' || !ctx.isProjectTrusted()) {
      return undefined;
    }
    cwd = ctx.cwd;
    const { decision, newlyMissing } = await settle.beforeSettle(ctx.signal);
    for (const name of newlyMissing) {
      ctx.ui.notify(
        `settle check: ${name} is not installed or not on PATH; settle checks skip it for this session`,
        'warning',
      );
    }
    if (decision.kind === 'give-up') {
      ctx.ui.notify(
        `settle check: ${decision.errors} error(s) remain after ${decision.attempts} attempts; run diagnostics to see them`,
        'warning',
      );
      return undefined;
    }
    if (decision.kind === 'settle') {
      return undefined;
    }
    ctx.ui.notify(
      `settle check: ${decision.errors} error(s), sent back to the model (attempt ${decision.attempt})`,
      'info',
    );
    return {
      entries: [
        ...event.entries,
        {
          type: 'custom_message',
          customType: MESSAGE_TYPE,
          content: decision.message,
          display: false,
        },
      ],
      continue: true,
    };
  });
}
