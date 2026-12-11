// Generated from init.ts by scripts/build.ts: do not edit.
export interface SessionFile {
    path: string;
    name: string;
    modified: number;
}
export declare function sessionFiles(directory: string): Array<SessionFile>;
export declare function newestSession(directory: string): string | undefined;
