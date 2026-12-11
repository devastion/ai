// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.basename = basename;
exports.text = text;
exports.truncate = truncate;
exports.firstLine = firstLine;
exports.wrapLine = wrapLine;
function basename(path) {
    return path.replace(/\/+$/, '').split('/').pop() ?? path;
}
function text(value) {
    return typeof value === 'string' ? value : '';
}
function truncate(value, length) {
    const single = value.replaceAll(/\s+/g, ' ').trim();
    return single.length > length ? `${single.slice(0, length)}…` : single;
}
function firstLine(value) {
    return (value
        .split('\n')
        .find((line) => line.trim() !== '')
        ?.trim() ?? '');
}
function wrapLine(line, columns) {
    const rows = [];
    for (let start = 0; start < line.length; start += columns) {
        rows.push(line.slice(start, start + columns));
    }
    return rows.length === 0 ? [''] : rows;
}
