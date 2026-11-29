/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return types are inferred */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { createModels, InMemoryCredentialStore, InMemoryModelsStore } from '@earendil-works/pi-ai';
import type {
  Context,
  Model,
  OAuthCredential,
  Provider,
  ProviderAuthInteraction,
  SimpleStreamOptions,
} from '@earendil-works/pi-ai';

import type { Config } from '../src/config.ts';
import { createAntigravity } from '../src/index.ts';
import type { Deps } from '../src/index.ts';
import { DEFAULT_BASE_URL, PROVIDER_ID } from '../src/meta.ts';
import { createFakeFetch, createFakeListener, STREAM_PATH } from './fake-net.ts';
import type { Responder } from './fake-net.ts';

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const ACCESS = 'ya29.TEST-ACCESS-TOKEN-0001';
export const REFRESH = '1//TEST-REFRESH-TOKEN-0123456789';
export const CLIENT_ID = 'test-client-id';
export const CLIENT_SECRET = 'test-client-secret-value';

export type HarnessOptions = {
  config?: Partial<Config>;
  env?: Record<string, string | undefined>;
  warnings?: string[];
};

export const MODEL_ID = 'gemini-3-pro-high';

export async function createHarness(options: HarnessOptions = {}) {
  const providers: Provider[] = [];
  const ui = createUiRecord();
  const net = createFakeFetch();
  const listener = createFakeListener();
  const credentials = new InMemoryCredentialStore();
  const clock = { now: Date.now() };
  const config: Config = {
    baseUrl: DEFAULT_BASE_URL,
    client: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, source: 'environment' },
    projectId: undefined,
    runtimeModel: undefined,
    imageInput: false,
    ...options.config,
  };
  const core = createFakePiCore({
    api: {
      registerProvider: (provider: Provider) => {
        providers.push(provider);
      },
    },
  });
  const deps: Deps = {
    fetch: net.fetch,
    env: () => options.env ?? {},
    now: () => clock.now,
    loadConfig: async () => {
      await Promise.resolve();
      return { config, warnings: options.warnings ?? [] };
    },
    listen: listener.listen,
  };
  const antigravity = await createAntigravity(core.api, deps);
  const provider = providers[0]!;
  const models = createModels({ credentials, modelsStore: new InMemoryModelsStore() });
  models.setProvider(provider);
  const ctx = {
    ui: recordingUi(ui),
    signal: undefined,
    modelRegistry: {
      getProviderAuth: async (id: string) => {
        const auth = await models.getAuth(id);
        return auth;
      },
      getModelsOfType: (type: 'chat', id: string) => models.getModelsOfType(type, id),
      refresh: async (refreshOptions: Parameters<typeof models.refresh>[0]) => {
        const result = await models.refresh(refreshOptions);
        return result;
      },
    },
  };

  /** Stores a logged-in credential, as pi does after a login. */
  async function seed(overrides: Partial<OAuthCredential> = {}): Promise<OAuthCredential> {
    const credential: OAuthCredential = {
      type: 'oauth',
      access: ACCESS,
      refresh: REFRESH,
      expires: Date.now() + 3_600_000,
      projectId: 'proj-1',
      email: 'user@example.com',
      ...overrides,
    };
    await credentials.modify(PROVIDER_ID, async () => {
      await Promise.resolve();
      return credential;
    });
    return credential;
  }

  function model(id = MODEL_ID): Model<'antigravity-cloud-code-assist'> {
    const found = models.getModel(PROVIDER_ID, id);
    if (found === undefined) {
      throw new Error(`no model ${id}`);
    }
    return found as Model<'antigravity-cloud-code-assist'>;
  }

  async function complete(context: Context, streamOptions: SimpleStreamOptions = {}, id = MODEL_ID) {
    const message = await models.completeSimple(model(id), context, streamOptions);
    return message;
  }

  return {
    core,
    ctx,
    deps,
    config,
    clock,
    antigravity,
    provider,
    providers,
    models,
    credentials,
    net,
    listener,
    notifications: ui.notifications,
    seed,
    model,
    complete,
    command: async (args: string) => {
      await core.command(PROVIDER_ID, args, ctx);
    },
    login: async (interaction: ProviderAuthInteraction) => {
      const credential = await models.login(PROVIDER_ID, 'oauth', interaction);
      return credential;
    },
    streamCalls: () => net.callsTo(STREAM_PATH),
  };
}

export function userContext(text = 'hi'): Context {
  return { messages: [{ role: 'user', content: text, timestamp: 0 }] };
}

/** Routes for a logged-in user: one SSE answer to every stream call. */
export function routeStream(h: Awaited<ReturnType<typeof createHarness>>, ...responders: Responder[]): void {
  h.net.route(STREAM_PATH, ...responders);
}
