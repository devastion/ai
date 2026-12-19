import { StringDecoder } from 'node:string_decoder';

import { asRecord } from '@devastion/shared/json';
import type { EventBus } from '@earendil-works/pi-coding-agent';

import type { SandboxMode } from '../extensions/sandbox/policy.ts';

export const sandboxQuery = 'sandbox:mode:query';
export const sandboxSetMode = 'sandbox:mode:set';
export const sandboxChanged = 'sandbox:mode:changed';
export type SandboxState = SandboxMode | 'blocked';

export function sandboxMode(events: EventBus) {
  let mode: SandboxState | undefined;
  events.emit(sandboxQuery, (value: SandboxState) => {
    mode = value;
  });
  return mode;
}

export const sshRoutingQuery = 'ssh:routing:query';

export type SshWorkspace = { cwd: string; home: string };

export function sshWorkspace(events: EventBus) {
  let target: SshWorkspace | null | undefined;
  events.emit(sshRoutingQuery, (workspace?: SshWorkspace) => {
    target = workspace ?? null;
  });
  return target;
}

export function isSshRouted(events: EventBus): boolean {
  return sshWorkspace(events) !== undefined;
}

export const checkSummariesQuery = 'harness:checks:query';

export { subagentFinished, subagentStarted } from '@devastion/shared/events';
export type { SubagentOutcome } from '@devastion/shared/events';

export const playbookReview = 'harness:playbook:review';

export const routerReviewPhase = 'router:review:phase';

// 'release' drops a phase pin so router/auto classifies prompts again.
export interface RouterReviewPhaseRequest {
  phase: 'plan' | 'implement' | 'release';
  applied?: boolean;
}

export type SubagentResult =
  | { agent: string; status: 'ok'; text: string }
  | { agent: string; status: 'error'; error: string };

export interface PlaybookReviewRequest {
  agents: Array<string>;
  readOnly: boolean;
  task: string;
  signal: AbortSignal;
  result?: Promise<Array<SubagentResult>>;
}

type RpcInput =
  | { type: 'abort' }
  | { type: 'prompt'; command: string; args: string };

function* rpcInputs(lines: Array<string>): Generator<RpcInput> {
  for (const line of lines) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    const record = asRecord(value);
    if (record?.type === 'abort') {
      yield { type: 'abort' };
    } else if (
      record?.type === 'prompt' &&
      typeof record.message === 'string'
    ) {
      const message = record.message;
      const space = message.indexOf(' ');
      yield {
        type: 'prompt',
        command: space === -1 ? message : message.slice(0, space),
        args: space === -1 ? '' : message.slice(space + 1),
      };
    }
  }
}

export function observeRpcInput(
  onBatch: (inputs: Iterable<RpcInput>) => void,
  onEnd: () => void,
  stream: NodeJS.ReadableStream = process.stdin,
) {
  const decoder = new StringDecoder('utf8');
  let tail = '';
  function onData(chunk: Buffer | string) {
    const lines = (
      tail + (typeof chunk === 'string' ? chunk : decoder.write(chunk))
    ).split('\n');
    tail = lines.pop() ?? '';
    if (lines.length) {
      onBatch(rpcInputs(lines));
    }
  }
  function attach(event: string | symbol = 'data') {
    if (event === 'data') {
      stream.off('newListener', attach);
      stream.prependListener('data', onData);
    }
  }
  if (stream.listenerCount('data')) {
    attach();
  } else {
    stream.on('newListener', attach);
  }
  stream.prependListener('end', onEnd);
  return () => {
    stream.off('newListener', attach);
    stream.off('data', onData);
    stream.off('end', onEnd);
  };
}
