import { clampThinkingLevel } from '@earendil-works/pi-ai';
import type {
  Api,
  FetchFunction,
  Model,
  SimpleStreamOptions,
  TranscriptContext,
} from '@earendil-works/pi-ai';

import { decodeAuthKey } from './apikey.ts';
import { budgetFor, runtimeIdFor } from './catalog.ts';
import { validateBaseUrl } from './config.ts';
import type { Config, Env } from './config.ts';
import { buildRequest } from './convert.ts';
import type { ThinkingSetting } from './convert.ts';
import { USER_AGENT } from './meta.ts';
import { resolveProject } from './project.ts';
import type { State } from './state.ts';

export type ProviderDeps = {
  readonly fetch: FetchFunction;
  readonly config: () => Config;
  readonly env: () => Env;
  readonly now: () => number;
  readonly state: State;
  /** Refreshes the session and returns the new access token, or undefined when it cannot. */
  readonly refreshToken: (signal: AbortSignal | undefined) => Promise<string | undefined>;
  readonly sleep?: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
};

/** One request: everything `stream` received. */
export type Call = {
  readonly deps: ProviderDeps;
  readonly model: Model<Api>;
  readonly context: TranscriptContext;
  readonly options: SimpleStreamOptions | undefined;
  readonly apiKey: string;
};

export type Prepared = {
  readonly url: string;
  readonly body: unknown;
  readonly token: string;
};

const HTTP_UNAUTHORIZED = 401;
const MIN_VISIBLE_TOKENS = 1024;
const THINKING_KEYS = ['minimal', 'low', 'medium', 'high'] as const;

/** Clamps the requested level to what the model supports, then turns it into a token budget. */
export function resolveThinking(
  model: Model<Api>,
  options: SimpleStreamOptions | undefined,
): ThinkingSetting {
  if (!model.reasoning || options?.reasoning === undefined) {
    return undefined;
  }
  const level = clampThinkingLevel(model, options.reasoning);
  const custom = THINKING_KEYS.find((key) => key === level);
  const wanted =
    (custom === undefined ? undefined : options.thinkingBudgets?.[custom]) ??
    budgetFor(model, level);
  if (wanted === undefined) {
    return undefined;
  }
  const limit = (options.maxTokens ?? model.maxTokens) - MIN_VISIBLE_TOKENS;
  const budget = Math.min(wanted, limit);
  return budget > 0 ? { budget } : undefined;
}

async function projectFor(
  call: Call,
  baseUrl: string,
  token: string,
  stored: string | undefined,
): Promise<string> {
  const { deps, options } = call;
  const config = deps.config();
  const fromEnv = deps.env()['ANTIGRAVITY_PROJECT_ID'];
  const project = await resolveProject({
    fetch: deps.fetch,
    baseUrl,
    token,
    signal: options?.signal,
    configured: config.projectId,
    fromEnv,
    stored: stored ?? deps.state.discoveredProject,
    ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }),
  });
  if (config.projectId === undefined && fromEnv === undefined && stored === undefined) {
    deps.state.rememberProject(project);
  }
  return project;
}

/** Validates the base URL, resolves the project and builds the payload (after `onPayload`). */
export async function prepare(call: Call): Promise<Prepared> {
  const { deps, model, options } = call;
  const baseUrl = validateBaseUrl(model.baseUrl);
  const auth = decodeAuthKey(call.apiKey);
  const project = await projectFor(call, baseUrl, auth.token, auth.projectId);
  const thinking = resolveThinking(model, options);
  const payload = buildRequest({
    model,
    runtimeId: runtimeIdFor(model.id, deps.config()),
    project,
    context: call.context,
    temperature: options?.temperature,
    maxTokens: options?.maxTokens ?? (thinking === undefined ? undefined : model.maxTokens),
    thinking,
    toolChoice: options?.toolChoice,
  });
  const replaced: unknown = await options?.onPayload?.(payload, model);
  return {
    url: `${baseUrl}/v1internal:streamGenerateContent?alt=sse`,
    body: replaced ?? payload,
    token: auth.token,
  };
}

/** Our headers, then the caller's; a `null` value removes one (case-insensitive). */
export function headersFor(
  token: string,
  extra: SimpleStreamOptions['headers'],
): Record<string, string> {
  const merged = new Map<string, [string, string]>(
    Object.entries({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'User-Agent': USER_AGENT,
    }).map(([name, value]) => [name.toLowerCase(), [name, value]]),
  );
  for (const [name, value] of Object.entries(extra ?? {})) {
    if (value === null) {
      merged.delete(name.toLowerCase());
    } else {
      merged.set(name.toLowerCase(), [name, value]);
    }
  }
  return Object.fromEntries(merged.values());
}

async function send(call: Call, prepared: Prepared, token: string): Promise<Response> {
  const { deps, model, options } = call;
  const response = await (options?.fetch ?? deps.fetch)(prepared.url, {
    method: 'POST',
    headers: headersFor(token, options?.headers),
    body: JSON.stringify(prepared.body),
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  });
  await options?.onResponse?.(
    { status: response.status, headers: Object.fromEntries(response.headers) },
    model,
  );
  return response;
}

/** Sends the request; on 401 refreshes the session once and sends again. */
export async function sendWithRefresh(
  call: Call,
  prepared: Prepared,
): Promise<{ response: Response; secrets: string[] }> {
  const response = await send(call, prepared, prepared.token);
  if (response.status !== HTTP_UNAUTHORIZED) {
    return { response, secrets: [prepared.token] };
  }
  await response.body?.cancel();
  const token = await call.deps.refreshToken(call.options?.signal);
  if (token === undefined) {
    return { response, secrets: [prepared.token] };
  }
  return { response: await send(call, prepared, token), secrets: [prepared.token, token] };
}
