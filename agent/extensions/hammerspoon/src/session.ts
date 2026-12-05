import { createHash, randomUUID } from 'node:crypto';

import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { Session } from './types.ts';
import { nonEmpty } from './util.ts';

const SESSION_ID_LENGTH = 16;
const TITLE_TAG_LENGTH = 4;
export const MAX_FIELD_LENGTH = 200;
export const SUMMARY_LENGTH = 140;

export function runError(aborted: boolean, message: AssistantMessage | null): string | null {
  if (aborted) {
    return 'Aborted';
  }
  if (message?.stopReason !== 'error') {
    return null;
  }
  const text = nonEmpty(message.errorMessage) ? message.errorMessage : 'Agent failed';
  return text.slice(0, MAX_FIELD_LENGTH);
}

export function lastAssistant(ctx: ExtensionContext): AssistantMessage | null {
  const last = ctx.sessionManager
    .getBranch()
    .findLast((entry) => entry.type === 'message' && entry.message.role === 'assistant');
  return last?.type === 'message' && last.message.role === 'assistant' ? last.message : null;
}

export function buildSession(pi: ExtensionAPI, ctx: ExtensionContext): Session {
  const file = ctx.sessionManager.getSessionFile();
  const sessionId = nonEmpty(file)
    ? createHash('sha256').update(file).digest('hex').slice(0, SESSION_ID_LENGTH)
    : randomUUID().replaceAll('-', '');
  const name = pi.getSessionName();
  const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
  return {
    sessionId,
    cwd: ctx.cwd,
    pid: process.pid,
    titleTag: sessionId.slice(0, TITLE_TAG_LENGTH),
    startedAt: new Date().toISOString(),
    ...(nonEmpty(name) ? { name: name.slice(0, MAX_FIELD_LENGTH) } : {}),
    ...(nonEmpty(model) ? { model: model.slice(0, MAX_FIELD_LENGTH) } : {}),
  };
}
