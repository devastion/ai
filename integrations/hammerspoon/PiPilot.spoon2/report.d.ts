// Generated from init.ts by scripts/build.ts: do not edit.
import type { RpcProcess } from './rpc.js';
export type ReportState = 'working' | 'waiting' | 'idle' | 'done' | 'ended';
export declare function reportStateOf(process: RpcProcess): ReportState;
export declare function reportToPi(process: RpcProcess, state: ReportState): void;
