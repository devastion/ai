// Generated from init.ts by scripts/build.ts: do not edit.
import type { RpcProcess } from './rpc.js';
export interface MenuActions {
    processes: () => Array<RpcProcess>;
    prompt: () => void;
    showPanel: (process: RpcProcess) => void;
    sessions: (process: RpcProcess) => void;
}
export declare function createMenu(menuActions: MenuActions): void;
export declare function renderMenu(live: Array<RpcProcess>): void;
export declare function destroyMenu(): void;
