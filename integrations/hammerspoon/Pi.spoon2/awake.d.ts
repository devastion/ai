// Generated from init.ts by scripts/build.ts: do not edit.
export type AwakeMode = 'auto' | 'on' | 'off';
export declare function releaseAwake(): void;
export declare function updateAwake(busy: boolean): void;
export declare function setAwakeMode(next: AwakeMode, busy: boolean): void;
export declare function awakeSummary(): string;
export declare function currentAwakeMode(): AwakeMode;
