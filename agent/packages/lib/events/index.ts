import { isRecord } from '../guards/index.ts';

/**
 * Event channels shared between extensions. A channel name is a wire contract: both sides import
 * it from here, and changing a string breaks every other extension that listens.
 */

/** The `ssh` extension publishes its status here. */
export const SSH_STATUS_EVENT = 'ssh/status/v1';
/** Publishing on this channel makes the `ssh` extension publish its current status again. */
export const SSH_STATUS_REQUEST_EVENT = 'ssh/status/request/v1';

/**
 * The `guard` extension is meant to publish `{ enabled: boolean }` here when it turns on or off.
 * It does not publish it yet; `vim-mode` listens already and treats silence as "enabled".
 */
export const GUARD_STATUS_EVENT = 'guard/status/v1';

/**
 * Tools that run shell commands for `guard` to inspect. An extension that registers such a tool
 * publishes a request; `guard` answers on {@link GUARD_SUPPORT_EVENT} at once, from a listener it
 * registers when it loads, so the answer does not depend on load order. Silence means no `guard`.
 */
export const GUARD_SUPPORT_EVENT = 'guard/support/v1';
export const GUARD_SUPPORT_REQUEST_EVENT = 'guard/support/request/v1';

export type GuardSupport = { readonly shellTools: readonly string[] };

/** `undefined` for any payload without a `shellTools` array of strings. */
export function parseGuardSupport(payload: unknown): GuardSupport | undefined {
  if (!isRecord(payload) || !Array.isArray(payload['shellTools'])) {
    return undefined;
  }
  const tools: unknown[] = payload['shellTools'];
  return {
    shellTools: tools.filter((tool): tool is string => typeof tool === 'string'),
  };
}

/** The `process` extension publishes the running background processes here on every change. */
export const PROCESS_STATUS_EVENT = 'process/status/v1';

export type ProcessStatusV1 = {
  readonly running: ReadonlyArray<{
    readonly name: string;
    readonly pid: number;
    readonly port?: number;
  }>;
};

/** Extensions publish usage events here; the `metrics` extension records them as `ext` records. */
export const METRICS_EVENT = 'metrics/event/v1';

export type MetricsEvent = {
  readonly ext: string;
  readonly name: string;
  readonly data?: Readonly<Record<string, string | number | boolean>>;
};

/** The part of pi's event bus that `emitMetric` needs. */
export type MetricsEventBus = { readonly emit: (channel: string, data: unknown) => void };

/** Publishes a metrics event. Never throws: a failing listener must not affect the caller. */
export function emitMetric(
  events: MetricsEventBus,
  ext: string,
  name: string,
  data?: MetricsEvent['data'],
): void {
  const payload: MetricsEvent = data === undefined ? { ext, name } : { ext, name, data };
  try {
    events.emit(METRICS_EVENT, payload);
  } catch {
    // metrics are best effort
  }
}

/** The `structured-output` extension publishes the outcome of each run here, when the run settles. */
export const STRUCTURED_OUTPUT_RESULT_EVENT = 'structured-output/result/v1';

export type StructuredOutputResult = {
  readonly ok: boolean;
  readonly schema: string;
  readonly value?: unknown;
  readonly error?: string;
};

/** `undefined` for any payload without a boolean `ok` and a string `schema`. */
export function parseStructuredOutputResult(payload: unknown): StructuredOutputResult | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }
  const { ok, schema, value, error } = payload;
  if (typeof ok !== 'boolean' || typeof schema !== 'string') {
    return undefined;
  }
  return {
    ok,
    schema,
    ...('value' in payload ? { value } : {}),
    ...(typeof error === 'string' ? { error } : {}),
  };
}

/** The `test-run` extension publishes the summary of each finished test run here. */
export const TEST_RUN_RESULT_EVENT = 'test-run/result/v1';

export type TestRunResult = {
  readonly runner: string;
  readonly failed: number;
  readonly passed: number;
  readonly skipped: number;
  readonly durationMs: number;
  readonly failures: ReadonlyArray<{
    readonly file: string;
    readonly line: number | undefined;
    readonly name: string;
  }>;
};

export type SshStatus =
  | { readonly active: false }
  | { readonly active: true; readonly path: string };

/** `undefined` for any payload that is not `{ active: object | null }`. */
export function parseSshStatus(payload: unknown): SshStatus | undefined {
  if (!isRecord(payload) || !('active' in payload)) {
    return undefined;
  }
  const { active } = payload;
  if (active === null) {
    return { active: false };
  }
  if (!isRecord(active)) {
    return undefined;
  }
  const { path } = active;
  return { active: true, path: typeof path === 'string' && path !== '' ? path : '/' };
}

/** The part of pi's event bus that {@link subscribeSshStatus} needs. */
export type SshStatusSource = {
  readonly on: (channel: string, handler: (data: unknown) => void | Promise<void>) => () => void;
};

/** The part of pi's event bus that {@link requestSshStatus} needs. */
export type SshStatusRequester = { readonly emit: (channel: string, data: unknown) => void };

/**
 * Calls `onStatus` for every valid payload on {@link SSH_STATUS_EVENT} and drops invalid ones.
 * Holds no state and sends no request. Returns the unsubscribe function from `events.on`.
 * Returns the callback's result to the bus, so pi awaits an async callback and logs its rejection.
 */
export function subscribeSshStatus(
  events: SshStatusSource,
  onStatus: (status: SshStatus) => void | Promise<void>,
): () => void {
  return events.on(SSH_STATUS_EVENT, (payload): void | Promise<void> => {
    const status = parseSshStatus(payload);
    return status === undefined ? undefined : onStatus(status);
  });
}

/**
 * Asks the `ssh` extension to publish its status again. pi's bus is synchronous, so the answer can
 * reach subscribers before this returns. No answer does not prove that `ssh` is absent: it may load
 * later or publish on a later change, so callers keep their default and keep listening.
 */
export function requestSshStatus(events: SshStatusRequester): void {
  events.emit(SSH_STATUS_REQUEST_EVENT, {});
}

/** The `readonly` extension publishes `{ active: boolean }` here when it turns on or off. */
export const READONLY_STATUS_EVENT = 'readonly/status/v1';
/** Publishing on this channel makes the `readonly` extension publish its current status again. */
export const READONLY_STATUS_REQUEST_EVENT = 'readonly/status/request/v1';

export type ReadonlyStatus = { readonly active: boolean };

/** `undefined` for any payload without a boolean `active`. */
export function parseReadonlyStatus(payload: unknown): ReadonlyStatus | undefined {
  if (!isRecord(payload) || typeof payload['active'] !== 'boolean') {
    return undefined;
  }
  return { active: payload['active'] };
}

export const PLAN_MODE_APPROVED_EVENT = 'plan-mode/approved/v1';

type PlanApprovalStep = { readonly title: string; readonly verify?: string };

export type PlanModeApprovedV1 = {
  readonly goal: string;
  readonly steps: ReadonlyArray<PlanApprovalStep & { readonly files?: readonly string[] }>;
  readonly pending: Array<Promise<boolean>>;
  readonly signal?: AbortSignal;
};

type ParsedPlanApproval = {
  readonly steps: PlanApprovalStep[];
  readonly pending: unknown[] | undefined;
  readonly signal: AbortSignal | undefined;
};

function parsePlanApprovalStep(step: unknown): PlanApprovalStep | undefined {
  if (!isRecord(step)) {
    return undefined;
  }
  const { title, verify } = step;
  if (typeof title !== 'string' || (verify !== undefined && typeof verify !== 'string')) {
    return undefined;
  }
  return verify === undefined ? { title } : { title, verify };
}

export function parsePlanApproval(payload: unknown): ParsedPlanApproval | undefined {
  if (!isRecord(payload) || !Array.isArray(payload['steps'])) {
    return undefined;
  }
  const rawSteps: unknown[] = payload['steps'];
  const steps: PlanApprovalStep[] = [];
  for (const rawStep of rawSteps) {
    const step = parsePlanApprovalStep(rawStep);
    if (step === undefined) {
      return undefined;
    }
    steps.push(step);
  }
  const { pending, signal } = payload;
  return {
    steps,
    pending: Array.isArray(pending) ? pending : undefined,
    signal: signal instanceof AbortSignal ? signal : undefined,
  };
}

/**
 * The `preset` extension publishes the active preset here on every apply, and again when
 * something publishes on {@link PRESET_REQUEST_EVENT}. Other extensions read a model by tier
 * from it instead of hard-coding one.
 */
export const PRESET_CHANGED_EVENT = 'preset/changed/v1';
export const PRESET_REQUEST_EVENT = 'preset/request/v1';

export type PresetChangedV1 = {
  readonly name: string;
  readonly main: { readonly provider: string; readonly model: string };
  readonly tiers: Readonly<
    Record<
      'strong' | 'mid' | 'cheap',
      { readonly provider: string; readonly model: string; readonly available: boolean }
    >
  >;
};
