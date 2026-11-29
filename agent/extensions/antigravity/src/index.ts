import { completeSubcommands } from '@devastion/pi-lib';
import type { LoadedJson } from '@devastion/pi-lib/config';
import { lazyOAuth } from '@earendil-works/pi-ai';
import type { FetchFunction, OAuthCredential } from '@earendil-works/pi-ai';
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { formatStatus, parseSubcommand, SUBCOMMANDS, USAGE } from './command.ts';
import { createAntigravityConfigLoader } from './config.ts';
import type { Config, Env } from './config.ts';
import { scrubSecrets } from './errors.ts';
import { PROVIDER_ID, PROVIDER_NAME } from './meta.ts';
import type { CallbackHandler, Listener } from './oauth.ts';
import { createAntigravityProvider, createState } from './provider.ts';
import type { State } from './provider.ts';

export type Deps = {
  readonly fetch: FetchFunction;
  readonly env: () => Env;
  readonly now: () => number;
  readonly loadConfig: () => Promise<LoadedJson<Config>>;
  /** Loaded with the OAuth module, so tests can pass a fake that opens no socket. */
  readonly listen?: (handler: CallbackHandler) => Promise<Listener>;
};

function processEnv(): Env {
  return process.env;
}

export function realDeps(): Deps {
  const load = createAntigravityConfigLoader(process.env);
  return {
    fetch: async (input, init) => {
      const response = await globalThis.fetch(input, init);
      return response;
    },
    env: processEnv,
    now: () => Date.now(),
    loadConfig: async () => {
      const loaded = await load();
      return loaded;
    },
  };
}

export type Antigravity = { readonly state: State };

async function status(
  ctx: ExtensionCommandContext,
  config: Config,
  state: State,
  now: number,
): Promise<void> {
  const auth = await ctx.modelRegistry.getProviderAuth(PROVIDER_ID);
  const text = formatStatus({
    config,
    state,
    apiKey: auth?.auth.apiKey,
    modelCount: ctx.modelRegistry.getModelsOfType('chat', PROVIDER_ID).length,
    now,
  });
  ctx.ui.notify(text, 'info');
}

async function refresh(ctx: ExtensionCommandContext, state: State): Promise<void> {
  state.clearTosBlock();
  const result = await ctx.modelRegistry.refresh({
    providers: [PROVIDER_ID],
    force: true,
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
  });
  const error = result.errors.get(PROVIDER_ID);
  if (error === undefined) {
    ctx.ui.notify(
      `${PROVIDER_ID}: model list refreshed (${ctx.modelRegistry.getModelsOfType('chat', PROVIDER_ID).length} models)`,
      'info',
    );
  } else {
    ctx.ui.notify(`${PROVIDER_ID}: refresh failed: ${scrubSecrets(error.message)}`, 'error');
  }
}

/** Registers the provider and the `/antigravity` command. Reads antigravity.json once. */
export async function createAntigravity(pi: ExtensionAPI, deps: Deps): Promise<Antigravity> {
  const loaded = await deps.loadConfig();
  const { config } = loaded;
  const state = createState();
  const session: { credential: OAuthCredential | undefined } = { credential: undefined };
  const oauth = lazyOAuth({
    name: PROVIDER_NAME,
    isSubscription: true,
    load: async () => {
      const module = await import('./oauth.ts');
      return module.createAntigravityOAuth({
        fetch: deps.fetch,
        config: () => config,
        env: deps.env,
        now: deps.now,
        listen: deps.listen ?? module.listenLoopback,
        onCredential: (credential) => {
          session.credential = credential;
        },
      });
    },
  });
  pi.registerProvider(
    createAntigravityProvider({
      fetch: deps.fetch,
      config: () => config,
      env: deps.env,
      now: deps.now,
      state,
      auth: { oauth },
      refreshToken: async (signal) => {
        const { credential } = session;
        const next =
          credential === undefined
            ? undefined
            : await oauth.refresh(credential, signal ?? new AbortController().signal);
        return next?.access;
      },
    }),
  );
  pi.on('session_start', (_event, ctx) => {
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
  });
  pi.registerCommand(PROVIDER_ID, {
    description: 'Google Antigravity provider: /antigravity [status|refresh]',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (argText, ctx) => {
      const sub = parseSubcommand(argText);
      if (sub === 'usage') {
        ctx.ui.notify(USAGE, 'warning');
      } else if (sub === 'refresh') {
        await refresh(ctx, state);
      } else {
        await status(ctx, config, state, deps.now());
      }
    },
  });
  return { state };
}

/** pi calls this once at load. */
// oxlint-disable-next-line import/no-default-export -- pi loads the default export of the entry
export default async function antigravity(pi: ExtensionAPI): Promise<void> {
  await createAntigravity(pi, realDeps());
}
