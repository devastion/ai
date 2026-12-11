// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sessionFiles = sessionFiles;
exports.newestSession = newestSession;
function sessionFiles(directory) {
    const names = hs.fs.list(directory) ?? [];
    return names
        .filter((name) => name.endsWith('.jsonl'))
        .flatMap((name) => {
        const path = `${directory}/${name}`;
        const modified = hs.fs.attributes(path)?.modificationDate;
        return modified === undefined ? [] : [{ path, name, modified }];
    })
        .toSorted((a, b) => b.modified - a.modified);
}
function newestSession(directory) {
    return sessionFiles(directory).at(0)?.path;
}
