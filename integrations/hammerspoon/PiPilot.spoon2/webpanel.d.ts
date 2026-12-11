// Generated from init.ts by scripts/build.ts: do not edit.
import type { RpcProcess } from './rpc.js';
interface PanelHandlers {
    pin: () => void;
    hide: () => void;
}
export interface PromptSpec {
    placeholder: string;
    prefill?: string;
}
export declare function webPanelEnabled(): boolean;
export declare function showWebPanel(process: RpcProcess, pinned: boolean, actions: PanelHandlers): void;
export declare function renderWebPanel(process: RpcProcess, pinned: boolean): void;
export declare function hideWebPanel(): void;
export declare function destroyWebPanel(): void;
export declare function askMultiline(spec: PromptSpec): Promise<string | null>;
export {};
