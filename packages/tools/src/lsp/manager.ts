import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Language, LspOptions } from '../config.ts';
import { LspClient, LspStartError } from './client.ts';
import { serverEnv } from './env.ts';
import {
  detectLanguage,
  languageId,
  resolveServer,
  workspaceRoot,
} from './servers.ts';
import type { ServerSpec } from './servers.ts';

const MS_PER_SECOND = 1000;
const KEY_SEPARATOR = '\u0000';

export interface Server {
  key: string;
  language: Language;
  root: string;
  spec: ServerSpec;
  client: LspClient;
  active: number;
  lastUsed: number;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
}

export interface LspFailure {
  kind: 'unsupported' | 'missing' | 'start-failed' | 'request-failed';
  file: string;
  message: string;
  language?: Language;
  root?: string;
  command?: string;
  hint?: string;
}

export interface OpenFile {
  file: string;
  uri: string;
  server: Server;
}

export type FileResult<T> =
  | { ok: true; value: T; server: Server }
  | { ok: false; failure: LspFailure };

interface Startup {
  cancelled: boolean;
  promise: Promise<Server>;
}

class LspFailureError extends Error {
  readonly failure: LspFailure;

  constructor(failure: LspFailure) {
    super(failure.message);
    this.name = 'LspFailureError';
    this.failure = failure;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function uriToPath(uri: string): string {
  try {
    return uri.startsWith('file:') ? fileURLToPath(uri) : uri;
  } catch {
    return uri;
  }
}

export class LspManager {
  readonly #options: () => LspOptions;
  readonly #cwd: () => string;
  readonly #trusted: () => boolean;
  readonly #servers = new Map<string, Server>();
  readonly #failures = new Map<string, LspFailure>();
  readonly #starting = new Map<string, Startup>();

  constructor(
    options: () => LspOptions,
    cwd: () => string,
    trusted: () => boolean,
  ) {
    this.#options = options;
    this.#cwd = cwd;
    this.#trusted = trusted;
  }

  cwd(): string {
    return this.#cwd();
  }

  servers(): ReadonlyArray<Server> {
    return [...this.#servers.values()];
  }

  failures(): ReadonlyArray<LspFailure> {
    return [...this.#failures.values()];
  }

  resolveServer(language: Language, root: string): ServerSpec {
    const options = this.#options();
    return resolveServer(language, root, {
      options,
      env: serverEnv(options.envAllowlist),
      trusted: this.#trusted(),
    });
  }

  async withFile<T>(
    path: string,
    signal: AbortSignal | undefined,
    run: (open: OpenFile) => Promise<T>,
  ): Promise<FileResult<T>> {
    const file = isAbsolute(path) ? path : resolve(this.#cwd(), path);
    let server: Server | undefined;
    try {
      server = await this.#serverFor(file, signal);
      server.active += 1;
      this.#clearIdle(server);
      const uri = pathToFileURL(file).href;
      server.client.open(uri, await readFile(file, 'utf8'));
      return { ok: true, value: await run({ file, uri, server }), server };
    } catch (error) {
      if (error instanceof LspFailureError) {
        return { ok: false, failure: error.failure };
      }
      return {
        ok: false,
        failure: {
          kind: 'request-failed',
          file,
          message: messageOf(error),
          ...(server !== undefined && {
            language: server.language,
            root: server.root,
            command: server.spec.command,
            hint: server.spec.hint,
          }),
        },
      };
    } finally {
      if (server !== undefined) {
        server.active = Math.max(0, server.active - 1);
        server.lastUsed = Date.now();
        this.#scheduleIdle(server);
      }
    }
  }

  async restart(language?: Language): Promise<void> {
    const matches = (key: string): boolean =>
      language === undefined || key.startsWith(`${language}${KEY_SEPARATOR}`);
    for (const [key, startup] of this.#starting) {
      if (matches(key)) {
        startup.cancelled = true;
        this.#starting.delete(key);
      }
    }
    const stopping = [...this.#servers.values()].filter((server) =>
      matches(server.key),
    );
    for (const server of stopping) {
      this.#clearIdle(server);
      this.#servers.delete(server.key);
    }
    for (const key of [...this.#failures.keys()].filter(matches)) {
      this.#failures.delete(key);
    }
    await Promise.allSettled(stopping.map((server) => server.client.stop()));
  }

  async #serverFor(
    file: string,
    signal: AbortSignal | undefined,
  ): Promise<Server> {
    signal?.throwIfAborted();
    const language = detectLanguage(file);
    if (language === undefined) {
      throw new LspFailureError({
        kind: 'unsupported',
        file,
        message: `no language server handles ${file}`,
      });
    }
    const root = workspaceRoot(file, this.#cwd());
    const key = `${language}${KEY_SEPARATOR}${root}`;
    const running = this.#servers.get(key);
    if (running?.client.ready() === true) {
      return running;
    }
    if (running !== undefined) {
      this.#clearIdle(running);
      this.#servers.delete(key);
    }
    const failed = this.#failures.get(key);
    if (failed !== undefined) {
      throw new LspFailureError({ ...failed, file });
    }
    const starting = this.#starting.get(key);
    if (starting !== undefined) {
      return starting.promise;
    }
    const startup: Startup = {
      cancelled: false,
      promise: Promise.resolve().then(async () =>
        this.#start(key, language, root, file, startup),
      ),
    };
    this.#starting.set(key, startup);
    try {
      return await startup.promise;
    } finally {
      if (this.#starting.get(key) === startup) {
        this.#starting.delete(key);
      }
    }
  }

  async #start(
    key: string,
    language: Language,
    root: string,
    file: string,
    startup: Startup,
  ): Promise<Server> {
    const options = this.#options();
    const spec = this.resolveServer(language, root);
    const rootUri = pathToFileURL(root).href;
    const client = new LspClient({
      command: spec.command,
      args: spec.args,
      rootUri,
      env: serverEnv(options.envAllowlist),
      ...(spec.initializationOptions !== undefined && {
        initializationOptions: spec.initializationOptions,
      }),
      languageId: (uri) => languageId(uriToPath(uri)),
    });
    const cancelled = (): LspFailureError =>
      new LspFailureError({
        kind: 'request-failed',
        file,
        language,
        root,
        message: `${language} language server start was cancelled by a restart`,
      });
    try {
      await client.start();
    } catch (error) {
      if (startup.cancelled) {
        throw cancelled();
      }
      const failure: LspFailure = {
        kind:
          error instanceof LspStartError && error.code === 'ENOENT'
            ? 'missing'
            : 'start-failed',
        file,
        language,
        root,
        command: spec.command,
        hint: spec.hint,
        message: messageOf(error),
      };
      this.#failures.set(key, failure);
      throw new LspFailureError(failure);
    }
    if (startup.cancelled) {
      await client.stop();
      throw cancelled();
    }
    const server: Server = {
      key,
      language,
      root,
      spec,
      client,
      active: 0,
      lastUsed: Date.now(),
      idleTimer: undefined,
    };
    this.#servers.set(key, server);
    return server;
  }

  #clearIdle(server: Server): void {
    clearTimeout(server.idleTimer);
    server.idleTimer = undefined;
  }

  #scheduleIdle(server: Server): void {
    this.#clearIdle(server);
    const timeoutMs = this.#options().idleTimeoutSeconds * MS_PER_SECOND;
    if (timeoutMs === 0) {
      return;
    }
    server.idleTimer = setTimeout(() => {
      if (server.active > 0 || Date.now() - server.lastUsed < timeoutMs) {
        this.#scheduleIdle(server);
        return;
      }
      this.#clearIdle(server);
      if (this.#servers.get(server.key) === server) {
        this.#servers.delete(server.key);
        void server.client.stop();
      }
    }, timeoutMs);
    server.idleTimer.unref();
  }
}
