// Generated from init.ts by scripts/build.ts: do not edit.
type ClipboardItems = Array<Record<string, Uint8Array>>;
export declare function snapshotClipboard(): ClipboardItems;
export declare function restoreClipboard(items: ClipboardItems): void;
export declare function waitUntil(timeoutSeconds: number, check: () => boolean): Promise<boolean>;
export {};
