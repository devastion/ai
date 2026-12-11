import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import type {
  AgentPayload,
  PayloadState,
  PayloadWait,
} from '@devastion/hammerspoon-spoon/payload';

const REPLY_LENGTH = 200;

export interface PayloadContext {
  id: string;
  cwd: string;
  pid: number;
  env: NodeJS.ProcessEnv;
  tmuxBin: string | undefined;
}

export interface PayloadDetails {
  name?: string | undefined;
  wait?: PayloadWait | undefined;
  last?: string | undefined;
}

export function findExecutable(
  name: string,
  path: string | undefined,
): string | undefined {
  for (const dir of (path ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) {
      continue;
    }
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  return undefined;
}

export function buildPayload(
  context: PayloadContext,
  state: PayloadState,
  at: number,
  details: PayloadDetails = {},
): AgentPayload {
  const payload: AgentPayload = {
    id: context.id,
    state,
    cwd: context.cwd,
    pid: context.pid,
    at,
  };
  if (details.name) {
    payload.name = details.name;
  }
  if (details.wait && state === 'waiting') {
    payload.wait = details.wait;
  }
  if (details.last && state === 'done') {
    payload.last = details.last;
  }
  const pane = context.env['TMUX_PANE'];
  const socket = context.env['TMUX']?.split(',')[0];
  if (pane && socket && context.tmuxBin !== undefined) {
    payload.tmuxPane = pane;
    payload.tmuxSocket = socket;
    payload.tmuxBin = context.tmuxBin;
  }
  const bundleId = context.env['__CFBundleIdentifier'];
  if (bundleId) {
    payload.bundleId = bundleId;
  }
  return payload;
}

function contentText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .flatMap((part: unknown) =>
      typeof part === 'object' &&
      part !== null &&
      'type' in part &&
      part.type === 'text' &&
      'text' in part &&
      typeof part.text === 'string'
        ? [part.text]
        : [],
    )
    .join('');
}

export function summarizeReply(
  messages: ReadonlyArray<unknown>,
): string | undefined {
  const reply = messages.findLast(
    (message) =>
      typeof message === 'object' &&
      message !== null &&
      'role' in message &&
      message.role === 'assistant',
  );
  if (typeof reply !== 'object' || reply === null || !('content' in reply)) {
    return undefined;
  }
  const line = contentText(reply.content)
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '');
  if (line === undefined) {
    return undefined;
  }
  return line.length > REPLY_LENGTH ? `${line.slice(0, REPLY_LENGTH)}…` : line;
}

export function handleScript(payload: AgentPayload): string {
  return `hs.spoons.Pi?.handle?.(${JSON.stringify(payload)})\n`;
}
