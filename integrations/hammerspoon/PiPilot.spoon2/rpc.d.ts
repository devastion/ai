// Generated from init.ts by scripts/build.ts: do not edit.
export type ProcessState = 'starting' | 'idle' | 'running' | 'retrying' | 'compacting' | 'dead';
export type DisplayState = ProcessState | 'waiting-ui';
export type JsonValue = string | number | boolean | null | Array<JsonValue> | JsonObject;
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
export declare function isRecord(value: unknown): value is JsonObject;
export declare function splitRecords(buffer: string): {
    records: string[];
    rest: string;
};
export declare function textOf(content: unknown): string;
export declare class RpcProcess {
    readonly root: string;
    state: ProcessState;
    reply: string;
    lastPrompt: string;
    tools: Array<string>;
    errorText: string | undefined;
    prefill: string | undefined;
    stopping: boolean;
    pid: number;
    readonly statuses: Map<string, string>;
    readonly widgets: Map<string, string[]>;
    lastActivity: number;
    private readonly options;
    private task;
    private buffer;
    private sequence;
    private runSeen;
    private readonly pending;
    private readonly dialogs;
    private stopTimer;
    constructor(options: RpcOptions);
    get alive(): boolean;
    get busy(): boolean;
    get displayState(): DisplayState;
    idleFor(milliseconds: number): boolean;
    start(): void;
    request(command: Json & {
        type: string;
    }): Promise<Json>;
    prompt(message: string): Promise<Json>;
    followUp(message: string): Promise<Json>;
    steer(message: string): Promise<Json>;
    abort(): Promise<Json>;
    newSession(): Promise<Json>;
    statusText(): string;
    switchSession(sessionPath: string): Promise<Json>;
    private resumeLatest;
    takePrefill(): string | undefined;
    answer(id: string, response: Json): void;
    stop(graceSeconds: number): void;
    kill(): void;
    private output;
    private receive;
    private response;
    private uiRequest;
    private display;
    private event;
    private apply;
    private streamText;
    private finishMessage;
    private setState;
    private exited;
}
