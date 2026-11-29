/* oxlint-disable typescript/prefer-readonly-parameter-types -- EventBus is pi's mutable platform type */
/* oxlint-disable unicorn/no-null -- the ssh/status/v1 payload uses null for "not connected" */
import type { EventBus } from '@earendil-works/pi-coding-agent';

export const STATUS_EVENT = 'ssh/status/v1';
export const STATUS_REQUEST_EVENT = 'ssh/status/request/v1';
export const STATUS_KEY = 'ssh';

export type RemoteState = {
  /** As given, e.g. `me@devbox`. */
  readonly host: string;
  /** Absolute remote working directory. */
  readonly path: string;
  /** `uname -s` of the remote. */
  readonly os: string;
  /** Commands the probe found. */
  readonly tools: readonly string[];
  /** Epoch milliseconds. */
  readonly since: number;
};

export type SshStatusV1 = {
  readonly active: null | {
    readonly host: string;
    readonly path: string;
    readonly os: string;
    readonly since: number;
  };
};

export function statusPayload(state: RemoteState | undefined): SshStatusV1 {
  if (state === undefined) {
    return { active: null };
  }
  const { host, path, os, since } = state;
  return { active: { host, path, os, since } };
}

export function statusText(state: RemoteState): string {
  return `⇄ ${state.host}:${state.path}`;
}

/** Emits the current state; the extension calls it on every change and on request. */
export function publishStatus(events: EventBus, state?: RemoteState): void {
  events.emit(STATUS_EVENT, statusPayload(state));
}

/** Re-emits the status whenever another extension asks. Returns the unsubscribe function. */
export function answerStatusRequests(
  events: EventBus,
  current: () => RemoteState | undefined,
): () => void {
  return events.on(STATUS_REQUEST_EVENT, () => {
    publishStatus(events, current());
  });
}
