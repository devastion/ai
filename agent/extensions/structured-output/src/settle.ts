/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { emitMetric, STRUCTURED_OUTPUT_RESULT_EVENT } from '@devastion/pi-lib';
import type { StructuredOutputResult } from '@devastion/pi-lib';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Env } from './env.ts';
import { fullJson } from './render.ts';
import { report } from './report.ts';
import { beginRun, decideSettle } from './state.ts';

const NOT_CALLED = 'structured_output was not called';

export function writeResult(env: Env, ctx: ExtensionContext, result: StructuredOutputResult): void {
  const { outPath } = env.session;
  if (outPath === undefined) {
    return;
  }
  const { ok, schema, value, error } = result;
  try {
    env.deps.writeOutput(
      outPath,
      `${fullJson(ok ? { ok, schema, value } : { ok, schema, error })}\n`,
    );
  } catch (error_: unknown) {
    const reason = error_ instanceof Error ? error_.message : String(error_);
    report(env, ctx, `structured-output: cannot write ${outPath}: ${reason}`, 'error');
  }
}

function publish(env: Env, ctx: ExtensionContext, result: StructuredOutputResult): void {
  const { pi, session } = env;
  writeResult(env, ctx, result);
  pi.events.emit(STRUCTURED_OUTPUT_RESULT_EVENT, result);
  emitMetric(pi.events, 'structured-output', 'result', {
    schema: result.schema,
    ok: result.ok,
    attempts: session.run.attempts + (result.ok ? 1 : 0),
  });
  if (result.ok || result.error === 'aborted') {
    return;
  }
  report(env, ctx, result.error ?? NOT_CALLED, 'error');
}

function failure(attempts: number): string {
  if (attempts === 0) {
    return NOT_CALLED;
  }
  return `${NOT_CALLED} (${String(attempts)} rejected ${attempts === 1 ? 'call' : 'calls'})`;
}

/** Final step of a run: writes the outcome file, emits the event and the metric, notifies. */
export function settle(env: Env, ctx: ExtensionContext, aborted: boolean): void {
  const { run } = env.session;
  const { schema } = run;
  if (schema === undefined) {
    return;
  }
  if (decideSettle(run) === 'ok') {
    publish(env, ctx, { ok: true, schema, value: run.result?.value });
  } else {
    publish(env, ctx, { ok: false, schema, error: aborted ? 'aborted' : failure(run.attempts) });
  }
  // A later run that no user prompt started must not publish this outcome again.
  env.session.run = beginRun();
}
