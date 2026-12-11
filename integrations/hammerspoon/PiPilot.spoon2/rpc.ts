export type ProcessState =
  | 'starting'
  | 'idle'
  | 'running'
  | 'retrying'
  | 'compacting'
  | 'dead';

export type DisplayState = ProcessState | 'waiting-ui';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | Array<JsonValue>
  | JsonObject;

export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

export type Json = JsonObject;

export interface RpcEvent extends JsonObject {
  type: string;
}

export interface UiRequest extends JsonObject {
  type: 'extension_ui_request';
  id: string;
  method: string;
}

export interface RpcOptions {
  root: string;
  command: string;
  args: Array<string>;
  sessionDir: string;
  path: string;
  log: (message: string) => void;
  onChange: (process: RpcProcess) => void;
  onSettled: (process: RpcProcess, aborted: boolean, hadRun: boolean) => void;
  onUiRequest: (process: RpcProcess, request: UiRequest) => void;
  latestSession: () => string | undefined;
}

interface Pending {
  command: string;
  resolve: (response: Json) => void;
  reject: (error: Error) => void;
}

const DIALOG_METHODS = new Set(['select', 'confirm', 'input', 'editor']);
const RETRYING_EVENTS = new Set([
  'auto_retry_start',
  'summarization_retry_scheduled',
]);
const RUNNING_EVENTS = new Set([
  'agent_start',
  'turn_start',
  'auto_retry_end',
  'compaction_end',
]);
const TOOL_SUMMARY_LENGTH = 80;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function splitRecords(buffer: string) {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  const records = parts.map((line) =>
    line.endsWith('\r') ? line.slice(0, -1) : line,
  );
  return { records, rest };
}

export function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .filter(
      (part): part is { type: 'text'; text: string } =>
        isRecord(part) && part.type === 'text' && typeof part.text === 'string',
    )
    .map((part) => part.text)
    .join('');
}

function summarize(args: unknown): string {
  const text = JSON.stringify(args) ?? '';
  return text.length > TOOL_SUMMARY_LENGTH
    ? `${text.slice(0, TOOL_SUMMARY_LENGTH)}…`
    : text;
}

export class RpcProcess {
  readonly root: string;
  state: ProcessState = 'starting';
  reply = '';
  lastPrompt = '';
  tools: Array<string> = [];
  errorText: string | undefined;
  prefill: string | undefined;
  stopping = false;
  pid = -1;
  readonly statuses = new Map<string, string>();
  readonly widgets = new Map<string, Array<string>>();
  lastActivity = Date.now();
  private readonly options: RpcOptions;
  private task: HSTask | null = null;
  private buffer = '';
  private sequence = 0;
  private runSeen = false;
  private readonly pending = new Map<string, Pending>();
  private readonly dialogs = new Set<string>();
  private stopTimer: HSTimer | null = null;

  constructor(options: RpcOptions) {
    this.root = options.root;
    this.options = options;
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get busy(): boolean {
    return (
      this.state === 'running' ||
      this.state === 'retrying' ||
      this.state === 'compacting'
    );
  }

  get displayState(): DisplayState {
    return this.dialogs.size > 0 ? 'waiting-ui' : this.state;
  }

  idleFor(milliseconds: number): boolean {
    return (
      this.state === 'idle' && Date.now() - this.lastActivity > milliseconds
    );
  }

  start(): void {
    const task = hs.task.create(
      '/usr/bin/env',
      [
        this.options.command,
        '--mode',
        'rpc',
        '--session-dir',
        this.options.sessionDir,
        ...this.options.args,
      ],
      (exitCode, exitReason, error) => {
        this.exited(exitCode, exitReason, error);
      },
      { ...hs.appinfo.environment, PATH: this.options.path },
      (stream, data) => {
        this.output(stream, data);
      },
    );
    task.workingDirectory = this.root;
    this.task = task;
    task.start();
    this.pid = task.pid;
    this.request({ type: 'get_state' })
      .then((data) => {
        if (this.state === 'starting') {
          this.setState(data.isStreaming === true ? 'running' : 'idle');
        }
        if (data.messageCount === 0) {
          this.resumeLatest();
        }
      })
      .catch((error: unknown) => {
        this.options.log(`get_state failed: ${String(error)}`);
      });
  }

  request(command: Json & { type: string }): Promise<Json> {
    return new Promise((resolve, reject) => {
      if (this.task === null || !this.alive) {
        reject(new Error('pi is not running'));
        return;
      }
      if (this.stopping) {
        reject(new Error('pi is stopping'));
        return;
      }
      this.sequence += 1;
      const id = `p${this.sequence}`;
      this.pending.set(id, { command: command.type, resolve, reject });
      this.lastActivity = Date.now();
      this.task.sendInput(JSON.stringify({ ...command, id }) + '\n');
    });
  }

  prompt(message: string): Promise<Json> {
    this.lastPrompt = message;
    return this.request({ type: 'prompt', message });
  }

  followUp(message: string): Promise<Json> {
    this.lastPrompt = message;
    return this.request({ type: 'follow_up', message });
  }

  steer(message: string): Promise<Json> {
    return this.request({ type: 'steer', message });
  }

  abort(): Promise<Json> {
    return this.request({ type: 'abort' });
  }

  newSession(): Promise<Json> {
    this.reply = '';
    this.tools = [];
    return this.request({ type: 'new_session' });
  }

  statusText(): string {
    return [...this.statuses.values()].join(' · ');
  }

  switchSession(sessionPath: string): Promise<Json> {
    this.reply = '';
    this.tools = [];
    this.lastPrompt = '';
    return this.request({ type: 'switch_session', sessionPath });
  }

  private resumeLatest(): void {
    const sessionPath = this.options.latestSession();
    if (sessionPath !== undefined) {
      this.switchSession(sessionPath).catch((error: unknown) => {
        this.options.log(`${this.root}: could not resume: ${String(error)}`);
      });
    }
  }

  takePrefill(): string | undefined {
    const prefill = this.prefill;
    this.prefill = undefined;
    return prefill;
  }

  answer(id: string, response: Json): void {
    if (!this.dialogs.delete(id)) {
      return;
    }
    this.task?.sendInput(
      JSON.stringify({ type: 'extension_ui_response', id, ...response }) + '\n',
    );
    this.options.onChange(this);
  }

  stop(graceSeconds: number): void {
    const task = this.task;
    if (task === null || this.stopping) {
      return;
    }
    this.stopping = true;
    task.closeInput();
    this.stopTimer = hs.timer.doAfter(graceSeconds, () => {
      if (!task.isRunning) {
        return;
      }
      task.terminate();
      this.stopTimer = hs.timer.doAfter(2, () => {
        if (task.isRunning) {
          task.interrupt();
        }
      });
    });
  }

  kill(): void {
    this.stopTimer?.stop();
    this.task?.closeInput();
    this.task?.terminate();
  }

  private output(stream: string, data: string): void {
    if (stream === 'stderr') {
      for (const line of data.split('\n')) {
        if (line.trim() !== '') {
          this.options.log(`${this.root}: ${line}`);
        }
      }
      return;
    }
    this.buffer += data;
    const { records, rest } = splitRecords(this.buffer);
    this.buffer = rest;
    for (const record of records) {
      this.receive(record);
    }
  }

  private receive(line: string): void {
    if (line === '') {
      return;
    }
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      this.options.log(`${this.root}: ignored a line that is not JSON`);
      return;
    }
    if (!isRecord(record) || typeof record.type !== 'string') {
      this.options.log(`${this.root}: ignored a record without a type`);
      return;
    }
    this.lastActivity = Date.now();
    const type = record.type;
    if (type === 'response') {
      this.response(record);
    } else if (type === 'extension_ui_request') {
      this.uiRequest(record);
    } else {
      this.event({ ...record, type });
    }
  }

  private response(record: JsonObject): void {
    if (typeof record.id !== 'string') {
      this.options.log(
        `${this.root}: ${String(record.command)} failed: ${String(record.error)}`,
      );
      return;
    }
    const pending = this.pending.get(record.id);
    if (pending === undefined) {
      return;
    }
    this.pending.delete(record.id);
    if (record.success !== true) {
      pending.reject(new Error(String(record.error ?? 'command failed')));
      return;
    }
    const data = isRecord(record.data) ? record.data : {};
    if (pending.command === 'prompt' && data.disposition === 'started') {
      if (this.state === 'idle' || this.state === 'starting') {
        this.setState('running');
      }
    }
    pending.resolve(data);
  }

  private uiRequest(record: JsonObject): void {
    const { id, method } = record;
    if (typeof id !== 'string' || typeof method !== 'string') {
      return;
    }
    const request: UiRequest = {
      ...record,
      type: 'extension_ui_request',
      id,
      method,
    };
    this.display(request);
    if (DIALOG_METHODS.has(request.method)) {
      this.dialogs.add(request.id);
      this.options.onChange(this);
    }
    this.options.onUiRequest(this, request);
  }

  private display(request: UiRequest): void {
    if (request.method === 'setStatus') {
      const key = String(request.statusKey);
      const value = request.statusText;
      if (typeof value === 'string' && value !== '') {
        this.statuses.set(key, value);
      } else {
        this.statuses.delete(key);
      }
      this.options.onChange(this);
    } else if (request.method === 'setWidget') {
      const key = String(request.widgetKey);
      const lines = request.widgetLines;
      if (Array.isArray(lines)) {
        this.widgets.set(
          key,
          lines.flatMap((line) => (typeof line === 'string' ? [line] : [])),
        );
      } else {
        this.widgets.delete(key);
      }
      this.options.onChange(this);
    }
  }

  private event(event: RpcEvent): void {
    const hadRun = this.runSeen;
    this.apply(event);
    if (event.type === 'agent_settled') {
      this.options.onSettled(this, event.aborted === true, hadRun);
    }
  }

  private apply(event: RpcEvent): void {
    const type = event.type;
    if (type === 'agent_start') {
      this.runSeen = true;
      this.reply = '';
      this.tools = [];
      this.errorText = undefined;
    }
    if (RUNNING_EVENTS.has(type)) {
      this.setState('running');
    } else if (RETRYING_EVENTS.has(type)) {
      this.setState('retrying');
    } else if (type === 'compaction_start') {
      this.setState('compacting');
    } else if (type === 'message_start' && isRecord(event.message)) {
      if (event.message.role === 'assistant') {
        this.reply = '';
      }
    } else if (type === 'message_update') {
      this.streamText(event.assistantMessageEvent);
    } else if (type === 'message_end') {
      this.finishMessage(event.message);
    } else if (type === 'tool_execution_start') {
      this.tools.push(`${String(event.toolName)} ${summarize(event.args)}`);
      this.tools = this.tools.slice(-5);
    } else if (type === 'agent_settled') {
      this.runSeen = false;
      this.setState('idle');
    }
    this.options.onChange(this);
  }

  private streamText(update: unknown): void {
    if (
      isRecord(update) &&
      update.type === 'text_delta' &&
      typeof update.delta === 'string'
    ) {
      this.reply += update.delta;
    }
  }

  private finishMessage(message: unknown): void {
    if (!isRecord(message) || message.role !== 'assistant') {
      return;
    }
    this.reply = textOf(message.content);
    this.errorText =
      message.stopReason === 'error' && typeof message.errorMessage === 'string'
        ? message.errorMessage
        : undefined;
  }

  private setState(state: ProcessState): void {
    if (this.state !== 'dead') {
      this.state = state;
    }
  }

  private exited(exitCode: number, exitReason: string, error?: string): void {
    this.task = null;
    this.stopTimer?.stop();
    this.state = 'dead';
    this.dialogs.clear();
    const reason = new Error(
      `pi exited (${exitReason}, code ${exitCode})${error ? `: ${error}` : ''}`,
    );
    for (const pending of this.pending.values()) {
      pending.reject(reason);
    }
    this.pending.clear();
    this.options.log(`${this.root}: ${reason.message}`);
    this.options.onChange(this);
  }
}
