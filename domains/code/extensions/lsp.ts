import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants } from 'node:fs';
import { access, open, realpath, stat } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { asRecord as record } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import * as rpc from 'vscode-jsonrpc/node';

import { isSshRouted } from '../../../apps/pi/lib/events.ts';
import {
  isPathWithin,
  privatePath,
  resolveToolPath,
} from '../../../apps/pi/lib/path.ts';

const methods = [
  'definition',
  'references',
  'hover',
  'documentSymbol',
] as const;
type Navigation = {
  method: (typeof methods)[number];
  position?: { line: number; character: number };
};

const fileLimit = 1024 * 1024;
const headerLimit = 8192;
const frameLimit = 4 * 1024 * 1024;
const rootMarkers = ['tsconfig.json', 'jsconfig.json', 'package.json'];
const languageIds = new Map([
  ['.ts', 'typescript'],
  ['.cts', 'typescript'],
  ['.mts', 'typescript'],
  ['.tsx', 'typescriptreact'],
  ['.js', 'javascript'],
  ['.cjs', 'javascript'],
  ['.mjs', 'javascript'],
  ['.jsx', 'javascriptreact'],
]);

async function snapshot(path: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size > fileLimit) {
      return;
    }

    const bytes = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    while (offset < bytes.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!bytesRead) {
        break;
      }
      offset += bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (
      offset !== Number(before.size) ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs
    ) {
      return;
    }
    return bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
}

async function projectRoot(
  file: string,
  workspace: string,
  signal: AbortSignal,
) {
  for (
    let dir = dirname(file);
    isPathWithin(workspace, dir);
    dir = dirname(dir)
  ) {
    if (dir === workspace) {
      break;
    }
    signal.throwIfAborted();
    for (const marker of rootMarkers) {
      const markerStat = await stat(join(dir, marker)).catch(() => undefined);
      if (markerStat?.isFile()) {
        return dir;
      }
    }
  }
  return workspace;
}

async function typescript(
  root: string,
  workspace: string,
  signal: AbortSignal,
) {
  for (let dir = root; isPathWithin(workspace, dir); dir = dirname(dir)) {
    signal.throwIfAborted();
    try {
      const pkg = await realpath(join(dir, 'node_modules', 'typescript'));
      if (isPathWithin(workspace, pkg)) {
        const bytes = await snapshot(join(pkg, 'package.json'), signal);
        const meta = bytes && record(JSON.parse(bytes.toString('utf8')));
        if (
          meta?.name === 'typescript' &&
          typeof meta.version === 'string' &&
          meta.version.startsWith('7.')
        ) {
          const exe = await realpath(join(pkg, 'bin', 'tsc'));
          if (isPathWithin(pkg, exe) && (await stat(exe)).isFile()) {
            await access(exe, constants.X_OK);
            return exe;
          }
        }
      }
    } catch {
      signal.throwIfAborted();
    }
    if (dir === workspace) {
      break;
    }
  }
}

function isRpcMessage(value: unknown): value is rpc.Message {
  const envelope = record(value);
  return (
    typeof envelope?.method === 'string' ||
    (envelope !== undefined && 'id' in envelope)
  );
}

class BoundedLspReader extends rpc.AbstractMessageReader {
  private buffer: Buffer = Buffer.alloc(0);
  private subscription?: rpc.Disposable;

  constructor(
    private readonly stdout: ChildProcessWithoutNullStreams['stdout'],
  ) {
    super();
  }

  listen(callback: rpc.DataCallback) {
    const receive = (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      try {
        while (this.subscription) {
          const header = this.buffer.indexOf('\r\n\r\n');
          if (header < 0 && this.buffer.length <= headerLimit) {
            return;
          }
          if (header < 0 || header > headerLimit) {
            throw new Error('Invalid LSP header');
          }
          const fields = this.buffer.subarray(0, header).toString('ascii');
          const length = Number(
            /^Content-Length: *(\d+)\r?$/im.exec(fields)?.[1],
          );
          if (
            !Number.isSafeInteger(length) ||
            length < 1 ||
            length > frameLimit
          ) {
            throw new Error('Invalid LSP frame length');
          }
          const end = header + 4 + length;
          if (this.buffer.length < end) {
            return;
          }
          const message: unknown = JSON.parse(
            this.buffer.toString('utf8', header + 4, end),
          );
          this.buffer = this.buffer.subarray(end);
          const envelope = record(message);
          if (
            envelope?.jsonrpc !== '2.0' ||
            ('result' in envelope && 'error' in envelope)
          ) {
            throw new Error('Invalid LSP message');
          }
          if (!isRpcMessage(message)) {
            throw new Error('Invalid LSP message');
          }
          callback(message);
        }
      } catch (error) {
        this.fireError(error);
      }
    };
    this.subscription = rpc.Disposable.create(() => {
      this.stdout.off('data', receive);
      this.subscription = undefined;
      this.buffer = Buffer.alloc(0);
    });
    this.stdout.on('data', receive);
    return this.subscription;
  }

  override dispose() {
    this.subscription?.dispose();
    super.dispose();
  }
}

class Client {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly connection: rpc.MessageConnection;
  private provider?: Record<string, unknown>;
  closed = false;

  constructor(exe: string, root: string) {
    this.child = spawn(exe, ['--lsp', '--stdio'], {
      cwd: root,
      stdio: 'pipe',
      detached: true,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
      },
    });
    this.child.stderr.resume();
    this.connection = rpc.createMessageConnection(
      new BoundedLspReader(this.child.stdout),
      new rpc.StreamMessageWriter(this.child.stdin),
    );
    this.connection.onRequest((method, params) => {
      const registrations = record(params)?.registrations;
      if (
        method === 'client/registerCapability' &&
        Array.isArray(registrations) &&
        registrations.every(
          (item) => record(item)?.method === 'workspace/didChangeConfiguration',
        )
      ) {
        return null;
      }
      return new rpc.ResponseError(
        rpc.ErrorCodes.MethodNotFound,
        'Method not supported',
      );
    });
    this.connection.onError(() => this.close());
    this.connection.onClose(() => this.close());
    this.child.stdout.once('end', () => this.close());
    this.child.stdout.once('error', () => this.close());
    this.child.once('error', () => this.close());
    this.child.once('exit', () => this.close());
    this.connection.listen();
  }

  async request(
    root: string,
    file: string,
    languageId: string,
    text: string,
    navigation?: Navigation,
  ) {
    if (!this.provider) {
      const rootUri = pathToFileURL(root).href;
      const result = record(
        await this.connection
          .sendRequest<unknown>('initialize', {
            processId: process.pid,
            rootUri,
            capabilities: {
              textDocument: {
                diagnostic: {},
                definition: {},
                references: {},
                hover: {},
                documentSymbol: {},
              },
            },
            initializationOptions: {
              disablePushDiagnostics: true,
              enableTelemetry: false,
              runExternalCode: false,
            },
          })
          .catch(() => undefined),
      );
      this.provider = record(result?.capabilities);
      if (!this.provider || this.closed) {
        this.close();
        return;
      }
      await this.connection.sendNotification('initialized', {});
    }

    const provider =
      this.provider[`${navigation?.method ?? 'diagnostic'}Provider`];
    if (!provider) {
      return;
    }
    if (navigation?.position) {
      const line = text.split(/\r?\n/u)[navigation.position.line];
      if (line === undefined || navigation.position.character > line.length) {
        throw new Error('Position outside the file.');
      }
    }
    const uri = pathToFileURL(file).href;
    const textDocument = { uri };
    await this.connection.sendNotification('textDocument/didOpen', {
      textDocument: { uri, languageId, text, version: 1 },
    });
    try {
      if (navigation) {
        const value = await this.connection.sendRequest<unknown>(
          `textDocument/${navigation.method}`,
          {
            textDocument,
            position: navigation.position,
            ...(navigation.method === 'references' && {
              context: { includeDeclaration: true },
            }),
          },
        );
        const items: Array<unknown> =
          value === null ? [] : Array.isArray(value) ? value : [value];
        return items;
      }
      const identifier = record(provider)?.identifier;
      const result = record(
        await this.connection.sendRequest<unknown>('textDocument/diagnostic', {
          textDocument,
          ...(typeof identifier === 'string' ? { identifier } : null),
        }),
      );
      if (
        !this.closed &&
        result?.kind === 'full' &&
        Array.isArray(result.items)
      ) {
        return result.items as Array<unknown>;
      }
    } finally {
      if (!this.closed) {
        await this.connection.sendNotification('textDocument/didClose', {
          textDocument,
        });
      }
    }
  }

  close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.connection.dispose();
    const pid = this.child.pid;
    if (pid) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (error) {
        if (record(error)?.code !== 'ESRCH') {
          this.child.kill('SIGKILL');
        }
      }
    }
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.stderr.destroy();
  }
}

class Diagnostics {
  private readonly clients = new Map<string, Client>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly lifetime = new AbortController();

  get signal() {
    return this.lifetime.signal;
  }

  close() {
    this.lifetime.abort();
    for (const client of this.clients.values()) {
      client.close();
    }
    this.clients.clear();
  }

  async check(
    workspace: string,
    file: string,
    languageId: string,
    signal: AbortSignal,
    navigation?: Navigation,
  ) {
    const bytes = await snapshot(file, signal);
    if (!bytes) {
      return;
    }
    const root = await projectRoot(file, workspace, signal);
    const previous = this.queues.get(root);
    const request = (async () => {
      await previous;
      signal.throwIfAborted();
      let client = this.clients.get(root);
      if (!client || client.closed) {
        const exe = await typescript(root, workspace, signal);
        if (!exe) {
          return;
        }
        signal.throwIfAborted();
        client = new Client(exe, root);
        this.clients.set(root, client);
      }
      const selected = client;
      const abort = () => selected.close();
      signal.addEventListener('abort', abort, { once: true });
      try {
        return await selected.request(
          root,
          file,
          languageId,
          bytes.toString('utf8'),
          navigation,
        );
      } finally {
        signal.removeEventListener('abort', abort);
      }
    })();
    const done = request.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(root, done);
    void done.then(() => {
      if (this.queues.get(root) === done) {
        this.queues.delete(root);
      }
    });
    const items = await request;
    if (!items || (await realpath(file)) !== file) {
      return;
    }
    const fresh = await snapshot(file, signal);
    if (fresh?.equals(bytes)) {
      return items;
    }
  }
}

function plain(text: string) {
  return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ');
}

function position(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function report(path: string, items: Array<unknown>) {
  const label = plain(path);
  const lines: Array<string> = [];
  let count = 0;
  for (const raw of items) {
    const item = record(raw);
    const start = record(record(item?.range)?.start);
    if (
      !position(start?.line) ||
      !position(start?.character) ||
      typeof item?.message !== 'string'
    ) {
      return;
    }
    const severity = item.severity ?? 1;
    if (severity === 2 || severity === 3 || severity === 4) {
      continue;
    }
    if (severity !== 1) {
      return;
    }
    count++;
    if (lines.length < 10) {
      lines.push(
        `${label}:${start.line + 1}:${start.character + 1} ${plain(item.message)}`,
      );
    }
  }
  const heading = count
    ? `LSP: ${count} ${count === 1 ? 'error' : 'errors'} in ${label}`
    : `LSP: no errors in ${label}`;
  const text = [heading, ...lines].join('\n');
  const bytes = Buffer.from(text);
  if (count === lines.length && bytes.length <= 4096) {
    return text;
  }
  const marker = '\n[LSP diagnostics truncated]';
  const clipped = new StringDecoder('utf8').write(
    bytes.subarray(0, 4096 - marker.length),
  );
  return clipped + marker;
}

async function formatNavigation(
  workspace: string,
  method: Navigation['method'],
  items: Array<unknown>,
) {
  if (!items.length) {
    return 'No matches.';
  }
  const lines: Array<string> = [];
  for (const raw of items.slice(0, 60)) {
    const item = record(raw);
    if (method === 'hover') {
      const contents = item?.contents;
      for (const part of Array.isArray(contents) ? contents : [contents]) {
        const value = typeof part === 'string' ? part : record(part)?.value;
        if (typeof value === 'string') {
          lines.push(plain(value).slice(0, 4096));
        }
        if (lines.length >= 10) {
          break;
        }
      }
      break;
    }
    const loc = record(item?.location) ?? item;
    const uri = loc?.uri ?? loc?.targetUri;
    const start = record(
      record(loc?.range ?? loc?.targetSelectionRange)?.start,
    );
    if (
      typeof uri !== 'string' ||
      !uri.startsWith('file:///') ||
      !position(start?.line) ||
      !position(start?.character)
    ) {
      continue;
    }
    const path = fileURLToPath(uri);
    if (!isPathWithin(workspace, path) || privatePath(path)) {
      continue;
    }
    const actual = await realpath(path).catch(() => undefined);
    if (!actual || !isPathWithin(workspace, actual) || privatePath(actual)) {
      continue;
    }
    const name =
      typeof item?.name === 'string'
        ? ` ${plain(item.name).slice(0, 160)}`
        : '';
    lines.push(
      `${plain(relative(workspace, actual))}:${start.line + 1}:${start.character + 1}${name}`,
    );
  }
  if (!lines.length) {
    return 'No readable workspace results.';
  }
  const text = lines.join('\n');
  return items.length > 60 || text.length > 8000
    ? `${text.slice(0, 8000)}\n[Results truncated]`
    : text;
}

export default function lspExtension(pi: ExtensionAPI) {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    return;
  }
  const diagnostics = new Diagnostics();
  pi.on('session_shutdown', () => diagnostics.close());

  const path = Type.String({ minLength: 1, maxLength: 4096 });
  const coordinate = Type.Integer({ minimum: 1, maximum: 2_147_483_647 });
  for (const method of methods) {
    const symbols = method === 'documentSymbol';
    pi.registerTool({
      name: `lsp_${symbols ? 'symbols' : method}`,
      label: `TypeScript ${method}`,
      description: `Local TS7 ${method} for TS/JS files.${symbols ? '' : ' Use 1-based line and UTF-16 column.'}`,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
      parameters: symbols
        ? Type.Object({ path }, { additionalProperties: false })
        : Type.Object(
            { path, line: coordinate, column: coordinate },
            { additionalProperties: false },
          ),
      async execute(_id, input, signal, _update, ctx) {
        if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
          throw new Error('Requires a trusted local workspace.');
        }
        const workspace = await realpath(ctx.cwd);
        const requested = resolveToolPath(input.path, ctx.cwd);
        if (privatePath(requested) || !isPathWithin(ctx.cwd, requested)) {
          throw new Error('Not a public workspace path.');
        }
        const file = await realpath(requested);
        const language = languageIds.get(extname(file));
        if (!language || !isPathWithin(workspace, file) || privatePath(file)) {
          throw new Error('Expected a local TS/JS workspace file.');
        }
        const stop = AbortSignal.any([
          diagnostics.signal,
          AbortSignal.timeout(8000),
          ...(signal ? [signal] : []),
        ]);
        const navigation: Navigation = { method };
        if (!symbols) {
          if (
            !(
              'line' in input &&
              'column' in input &&
              typeof input.line === 'number' &&
              typeof input.column === 'number'
            )
          ) {
            throw new Error('Provide a line and column.');
          }
          navigation.position = {
            line: input.line - 1,
            character: input.column - 1,
          };
        }
        const items = await diagnostics.check(
          workspace,
          file,
          language,
          stop,
          navigation,
        );
        stop.throwIfAborted();
        if (!items) {
          throw new Error(
            'Local TypeScript 7 server unavailable, unsupported method or stale file.',
          );
        }
        const text = await formatNavigation(workspace, method, items);
        return { content: [{ type: 'text', text }], details: undefined };
      },
    });
  }

  pi.on('tool_result', async (event, ctx) => {
    if (
      event.isError ||
      (event.toolName !== 'edit' && event.toolName !== 'write')
    ) {
      return;
    }
    const input = event.input.path;
    if (
      typeof input !== 'string' ||
      !ctx.isProjectTrusted() ||
      isSshRouted(pi.events)
    ) {
      return;
    }

    const signal = AbortSignal.any([
      AbortSignal.timeout(3000),
      diagnostics.signal,
      ...(ctx.signal ? [ctx.signal] : []),
    ]);
    if (signal.aborted) {
      return;
    }
    const cancelled = Promise.withResolvers<undefined>();
    const cancel = () => cancelled.resolve(undefined);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const check = (async () => {
        const path = resolveToolPath(input, ctx.cwd);
        const workspace = await realpath(ctx.cwd);
        signal.throwIfAborted();
        const file = await realpath(path);
        const languageId = languageIds.get(extname(file));
        if (!languageId || !isPathWithin(workspace, file)) {
          return;
        }
        const items = await diagnostics.check(
          workspace,
          file,
          languageId,
          signal,
        );
        return items && report(relative(workspace, file), items);
      })();
      const text = await Promise.race([check, cancelled.promise]);
      if (!text || signal.aborted) {
        return;
      }
      return {
        content: [...event.content, { type: 'text', text }],
        structuredContent: event.structuredContent,
      };
    } catch {
      return;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  });
}
