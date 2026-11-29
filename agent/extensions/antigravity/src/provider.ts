import { createAssistantMessageEventStream, createProvider } from '@earendil-works/pi-ai';
import type {
  Api,
  AssistantMessageEvent,
  Provider,
  ProviderAuth,
  RefreshModelsContext,
  SimpleStreamOptions,
  StreamFunction,
} from '@earendil-works/pi-ai';

import { decodeAuthKey } from './apikey.ts';
import { createFetchModels, fallbackModels, isFresh } from './catalog.ts';
import { classifyHttpError, scrubSecrets } from './errors.ts';
import { createAssembler, parseEvent } from './events.ts';
import type { Assembler } from './events.ts';
import { NOT_LOGGED_IN, PROVIDER_ID, PROVIDER_NAME } from './meta.ts';
import { prepare, sendWithRefresh } from './request.ts';
import type { Call, ProviderDeps } from './request.ts';
import { readSse } from './sse.ts';

export { createState } from './state.ts';
export type { State } from './state.ts';
export type { ProviderDeps } from './request.ts';

type Emit = (events: AssistantMessageEvent[]) => void;

const TOS_BLOCKED = `${PROVIDER_ID}: blocked after a terms of service rejection; run /antigravity refresh to try again`;

/** Parses one SSE payload, shows it to the observer hook, and feeds the assembler. */
async function feed(
  call: Call,
  assembler: Assembler,
  data: string,
): Promise<AssistantMessageEvent[]> {
  const parsed = parseEvent(data);
  if (parsed.ok) {
    await call.options?.onProviderStreamEvent?.(parsed.value, call.model);
  }
  return assembler.push(parsed);
}

function isAborted(call: Call): boolean {
  return call.options?.signal?.aborted === true;
}

async function consume(
  call: Call,
  response: Response,
  assembler: Assembler,
  emit: Emit,
): Promise<void> {
  if (response.body === null) {
    emit(assembler.fail(`${PROVIDER_ID}: the response had no body`));
    return;
  }
  emit(assembler.start());
  for await (const data of readSse(response.body, call.options?.signal)) {
    emit(await feed(call, assembler, data));
    if (assembler.isTerminated()) {
      return;
    }
  }
  emit(isAborted(call) ? assembler.abort() : assembler.finish());
}

async function run(call: Call, assembler: Assembler, emit: Emit): Promise<void> {
  const { deps } = call;
  if (deps.state.tosBlocked) {
    emit(assembler.fail(TOS_BLOCKED));
    return;
  }
  const prepared = await prepare(call);
  const { response, secrets } = await sendWithRefresh(call, prepared);
  if (!response.ok) {
    const failure = classifyHttpError(
      response.status,
      scrubSecrets(await response.text(), secrets),
    );
    if (failure.kind === 'tos') {
      deps.state.blockTos();
    }
    emit(assembler.fail(failure.message));
    return;
  }
  await consume(call, response, assembler, emit);
}

function describe(error: unknown, secrets: readonly string[]): string {
  const text = error instanceof Error ? error.message : String(error);
  const clean = scrubSecrets(text, secrets);
  return clean.startsWith(`${PROVIDER_ID}:`) ? clean : `${PROVIDER_ID}: ${clean}`;
}

async function drive(call: Call, assembler: Assembler, emit: Emit, end: () => void): Promise<void> {
  try {
    await run(call, assembler, emit);
  } catch (error: unknown) {
    const { token } = decodeAuthKey(call.apiKey);
    emit(isAborted(call) ? assembler.abort() : assembler.fail(describe(error, [token])));
  } finally {
    end();
  }
}

/** One function serves `stream` and `streamSimple`: the wire has no separate simple mode. */
export function createStreamFunction(deps: ProviderDeps): StreamFunction<Api, SimpleStreamOptions> {
  return (model, context, options) => {
    const apiKey = options?.apiKey;
    if (apiKey === undefined || apiKey === '') {
      throw new Error(NOT_LOGGED_IN);
    }
    const stream = createAssistantMessageEventStream();
    const assembler = createAssembler(model, deps.now);
    function emit(events: AssistantMessageEvent[]): void {
      for (const event of events) {
        stream.push(event);
      }
    }
    void drive({ deps, model, context, options, apiKey }, assembler, emit, () => {
      stream.end();
    });
    return stream;
  };
}

export type ProviderBuild = ProviderDeps & { readonly auth: ProviderAuth };

/** The Provider: pi's own persistence through `fetchModels`, plus a TTL gate in front of it. */
export function createAntigravityProvider(build: ProviderBuild): Provider {
  const config = build.config();
  const stream = createStreamFunction(build);
  const base = createProvider({
    id: PROVIDER_ID,
    name: PROVIDER_NAME,
    baseUrl: config.baseUrl,
    auth: build.auth,
    models: fallbackModels(config),
    fetchModels: createFetchModels({
      fetch: build.fetch,
      config: build.config,
      env: build.env,
      now: build.now,
    }),
    api: { stream, streamSimple: stream },
  });
  function mayUseNetwork(context: RefreshModelsContext): boolean {
    const loggedIn = context.credential?.type === 'oauth';
    const fresh = isFresh(context.stored?.checkedAt, build.now()) && context.force !== true;
    return context.allowNetwork && loggedIn && !fresh;
  }
  async function refreshModels(context: RefreshModelsContext): Promise<void> {
    const network = mayUseNetwork(context);
    build.state.markCatalogChecked(context.stored?.checkedAt ?? build.state.catalogCheckedAt);
    await base.refreshModels?.({ ...context, allowNetwork: network });
    if (network && !context.signal.aborted) {
      build.state.markCatalogChecked(build.now());
    }
  }
  return { ...base, refreshModels };
}
