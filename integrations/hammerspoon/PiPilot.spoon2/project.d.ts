// Generated from init.ts by scripts/build.ts: do not edit.
export interface Context {
    selection: string | undefined;
    app: string | undefined;
    title: string | undefined;
    finderSelection: string | undefined;
    ocr: string | undefined;
}
export declare function frontPath(): string | null;
export declare function rootOf(path: string): string | null;
export declare function captureContext(withOcr: boolean, maxLength: number): Promise<Context>;
export declare function formatContext(context: Context): string;
export declare function regionText(maxLength: number): Promise<string | undefined>;
