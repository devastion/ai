import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { isObject, parseJson, str } from '../json.ts';
import type { Json, JsonObject } from '../json.ts';
import {
  decodeDiagnostics,
  decodeHighlights,
  decodeHover,
  decodeLocations,
  decodeSymbols,
} from './protocol.ts';
import type {
  DocumentSymbol,
  Highlight,
  Location,
  LspDiagnostic,
  Position,
} from './protocol.ts';

const HEADER_END = '\r\n\r\n';
const CONTENT_LENGTH = /Content-Length:\s*(\d+)/iu;
const REQUEST_TIMEOUT_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 1000;

export interface ClientOptions {
  command: string;
  args: ReadonlyArray<string>;
  rootUri: string;
  env: Record<string, string>;
  initializationOptions?: JsonObject;
  languageId: (uri: string) => string;
}

export class LspStartError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'LspStartError';
    this.code = code;
  }
}

interface Pending {
  resolve: (value: Json | undefined) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface OpenDocument {
  version: number;
  text: string;
}

const CAPABILITIES: JsonObject = {
  textDocument: {
    diagnostic: {},
    publishDiagnostics: { relatedInformation: true, versionSupport: true },
    hover: { contentFormat: ['markdown', 'plaintext'] },
    definition: { linkSupport: true },
    references: {},
    documentSymbol: { hierarchicalDocumentSymbolSupport: true },
  },
  workspace: { workspaceFolders: true },
};

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : undefined;
}

function numericId(value: Json | undefined): number | undefined {
  if (typeof value === 'number') {
    return value;
  }
  return typeof value === 'string' && /^-?\d+$/u.test(value)
    ? Number(value)
    : undefined;
}

export class LspClient {
  readonly #options: ClientOptions;
  #process: ChildProcessWithoutNullStreams | undefined;
  #buffer = Buffer.alloc(0);
  #nextId = 1;
  #version = 0;
  #ready = false;
  #pullDiagnostics = false;
  readonly #pending = new Map<number, Pending>();
  readonly #documents = new Map<string, OpenDocument>();
  readonly #diagnostics = new Map<string, Array<LspDiagnostic>>();
  readonly #waiters = new Map<string, Set<() => void>>();

  constructor(options: ClientOptions) {
    this.#options = options;
  }

  async start(): Promise<void> {
    const { command, args, env } = this.#options;
    const child = spawn(command, [...args], { stdio: 'pipe', env });
    this.#process = child;
    const failed = new Promise<never>((_resolve, reject) => {
      child.on('error', (error) => {
        reject(
          new LspStartError(
            errorCode(error) === 'ENOENT'
              ? `command "${command}" not found`
              : `failed to start ${command}: ${error.message}`,
            errorCode(error),
          ),
        );
      });
      child.on('close', () => {
        if (!this.#ready) {
          reject(new LspStartError(`${command} exited before it initialized`));
        }
        this.#closed(new Error(`${command} exited`));
      });
    });
    failed.catch(() => undefined);
    child.stderr.resume();
    child.stdout.on('data', (chunk: Buffer) => {
      this.#buffer = Buffer.concat([this.#buffer, chunk]);
      this.#drain();
    });
    try {
      const result = await Promise.race([this.#initialize(), failed]);
      const capabilities = isObject(result)
        ? result['capabilities']
        : undefined;
      this.#pullDiagnostics =
        isObject(capabilities) &&
        capabilities['diagnosticProvider'] !== undefined;
      this.#notify('initialized', {});
      this.#ready = true;
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  ready(): boolean {
    return this.#ready;
  }

  openCount(): number {
    return this.#documents.size;
  }

  open(uri: string, text: string): void {
    const existing = this.#documents.get(uri);
    if (existing?.text === text) {
      return;
    }
    this.#version += 1;
    const version = this.#version;
    this.#documents.set(uri, { version, text });
    this.#diagnostics.delete(uri);
    if (existing === undefined) {
      this.#notify('textDocument/didOpen', {
        textDocument: {
          uri,
          languageId: this.#options.languageId(uri),
          version,
          text,
        },
      });
      return;
    }
    this.#notify('textDocument/didChange', {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    });
  }

  async hover(uri: string, at: Position): Promise<string> {
    return decodeHover(
      await this.#request('textDocument/hover', {
        textDocument: { uri },
        position: { ...at },
      }),
    );
  }

  async definition(uri: string, at: Position): Promise<Array<Location>> {
    return decodeLocations(
      await this.#request('textDocument/definition', {
        textDocument: { uri },
        position: { ...at },
      }),
    );
  }

  async references(
    uri: string,
    at: Position,
    includeDeclaration: boolean,
  ): Promise<Array<Location>> {
    return decodeLocations(
      await this.#request('textDocument/references', {
        textDocument: { uri },
        position: { ...at },
        context: { includeDeclaration },
      }),
    );
  }

  async highlights(uri: string, at: Position): Promise<Array<Highlight>> {
    return decodeHighlights(
      await this.#request('textDocument/documentHighlight', {
        textDocument: { uri },
        position: { ...at },
      }),
    );
  }

  async symbols(uri: string): Promise<Array<DocumentSymbol>> {
    return decodeSymbols(
      await this.#request('textDocument/documentSymbol', {
        textDocument: { uri },
      }),
    );
  }

  async waitForDiagnostics(
    uri: string,
    timeoutMs: number,
  ): Promise<Array<LspDiagnostic> | undefined> {
    const document = this.#documents.get(uri);
    if (document === undefined) {
      return undefined;
    }
    const cached = this.#diagnostics.get(uri);
    if (cached !== undefined) {
      return cached;
    }
    if (this.#pullDiagnostics) {
      const report = await this.#request(
        'textDocument/diagnostic',
        { textDocument: { uri } },
        timeoutMs,
      ).catch(() => undefined);
      if (this.#documents.get(uri) !== document || !isObject(report)) {
        return undefined;
      }
      const items = decodeDiagnostics(report['items']);
      this.#diagnostics.set(uri, items);
      return items;
    }
    await this.#published(uri, timeoutMs);
    return this.#documents.get(uri) === document
      ? this.#diagnostics.get(uri)
      : undefined;
  }

  async stop(): Promise<void> {
    if (this.#ready) {
      try {
        await this.#request('shutdown', null, SHUTDOWN_TIMEOUT_MS);
        this.#notify('exit', null);
      } catch {
        this.#ready = false;
      }
    }
    this.#closed(new Error('language server stopped'));
    this.#process?.kill();
    this.#process = undefined;
  }

  #initialize(): Promise<Json | undefined> {
    const { rootUri, initializationOptions } = this.#options;
    return this.#request('initialize', {
      processId: process.pid,
      rootUri,
      capabilities: CAPABILITIES,
      workspaceFolders: [{ uri: rootUri, name: 'workspace' }],
      ...(initializationOptions !== undefined && { initializationOptions }),
    });
  }

  #published(uri: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const waiters = this.#waiters.get(uri) ?? new Set();
      this.#waiters.set(uri, waiters);
      const done = (): void => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      waiters.add(done);
    });
  }

  #closed(error: Error): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
    for (const waiters of this.#waiters.values()) {
      for (const done of waiters) {
        done();
      }
    }
    this.#waiters.clear();
    this.#documents.clear();
    this.#diagnostics.clear();
    this.#ready = false;
    this.#pullDiagnostics = false;
  }

  #request(
    method: string,
    params: Json,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Json | undefined> {
    return new Promise((resolve, reject) => {
      const id = this.#nextId;
      this.#nextId += 1;
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  #notify(method: string, params: Json): void {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  #send(message: JsonObject): void {
    const stdin = this.#process?.stdin;
    if (stdin?.writable !== true) {
      throw new Error('language server is not running');
    }
    const body = Buffer.from(JSON.stringify(message), 'utf8');
    stdin.write(
      Buffer.concat([
        Buffer.from(`Content-Length: ${body.length}${HEADER_END}`, 'ascii'),
        body,
      ]),
    );
  }

  #drain(): void {
    for (;;) {
      const headerEnd = this.#buffer.indexOf(HEADER_END);
      if (headerEnd === -1) {
        return;
      }
      const bodyStart = headerEnd + HEADER_END.length;
      const match = CONTENT_LENGTH.exec(
        this.#buffer.subarray(0, headerEnd).toString('ascii'),
      );
      if (match === null) {
        this.#buffer = this.#buffer.subarray(bodyStart);
        continue;
      }
      const length = Number(match[1]);
      if (this.#buffer.length < bodyStart + length) {
        return;
      }
      const body = this.#buffer.subarray(bodyStart, bodyStart + length);
      this.#buffer = this.#buffer.subarray(bodyStart + length);
      const message = parseJson(body.toString('utf8'));
      if (isObject(message)) {
        this.#handle(message);
      }
    }
  }

  #handle(message: JsonObject): void {
    const id = numericId(message['id']);
    const pending = id === undefined ? undefined : this.#pending.get(id);
    if (
      id !== undefined &&
      pending !== undefined &&
      message['method'] === undefined
    ) {
      this.#pending.delete(id);
      clearTimeout(pending.timer);
      const error = message['error'];
      if (isObject(error)) {
        pending.reject(
          new Error(
            `LSP error ${String(error['code'])}: ${str(error['message'])}`,
          ),
        );
      } else {
        pending.resolve(message['result']);
      }
      return;
    }
    if (message['method'] === 'textDocument/publishDiagnostics') {
      this.#publish(message['params']);
      return;
    }
    if (typeof message['method'] === 'string' && message['id'] !== undefined) {
      this.#send({ jsonrpc: '2.0', id: message['id'], result: null });
    }
  }

  #publish(params: Json | undefined): void {
    if (!isObject(params) || typeof params['uri'] !== 'string') {
      return;
    }
    const uri = params['uri'];
    const document = this.#documents.get(uri);
    const version = params['version'];
    if (
      document === undefined ||
      (typeof version === 'number' && version !== document.version)
    ) {
      return;
    }
    this.#diagnostics.set(uri, decodeDiagnostics(params['diagnostics']));
    for (const done of this.#waiters.get(uri) ?? []) {
      done();
    }
  }
}
