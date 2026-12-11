// Generated from init.ts by scripts/build.ts: do not edit.
import type { RpcProcess, UiRequest } from './rpc.js';
export interface AskSpec {
    placeholder: string;
    choices?: Array<string>;
    prefill?: string;
    timeoutMs?: number;
}
export declare function askText(spec: AskSpec): Promise<string | null>;
export declare function queueDialog(process: RpcProcess, request: UiRequest): void;
export declare function ask(spec: AskSpec): Promise<string | null>;
