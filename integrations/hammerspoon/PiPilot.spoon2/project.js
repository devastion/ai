// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.frontPath = frontPath;
exports.rootOf = rootOf;
exports.captureContext = captureContext;
exports.formatContext = formatContext;
exports.regionText = regionText;
const log_js_1 = require("./log.js");
const FINDER = 'com.apple.finder';
const TITLE_SEPARATORS = [' — ', ' - '];
const FINDER_SELECTION = `tell application "Finder"
  set selected to selection
  if (count of selected) is 0 then return ""
  return POSIX path of ((item 1 of selected) as alias)
end tell`;
const SCREENCAPTURE = '/usr/sbin/screencapture';
function parentOf(path) {
    const index = path.lastIndexOf('/');
    return index <= 0 ? '/' : path.slice(0, index);
}
function expandHome(path) {
    return path.startsWith('~/')
        ? `${hs.fs.homeDirectory()}${path.slice(1)}`
        : path;
}
function fileFromUrl(url) {
    return url.startsWith('file://')
        ? decodeURIComponent(url.slice('file://'.length))
        : null;
}
function pathFromTitle(title) {
    if (title === null) {
        return null;
    }
    const head = TITLE_SEPARATORS.reduce((text, separator) => text.split(separator)[0] ?? text, title).trim();
    return head.startsWith('/') || head.startsWith('~/')
        ? expandHome(head)
        : null;
}
function documentOf(window) {
    const document = hs.ax
        .windowElement(window)
        ?.attributeValue('AXDocument');
    return typeof document === 'string' ? fileFromUrl(document) : null;
}
function frontPath() {
    const window = hs.window.frontmostWindow();
    if (window === null) {
        return null;
    }
    return documentOf(window) ?? pathFromTitle(window.title);
}
function rootOf(path) {
    let directory = path;
    for (;;) {
        if (hs.fs.exists(`${directory}/.git`)) {
            return directory;
        }
        if (directory === '/') {
            return null;
        }
        directory = parentOf(directory);
    }
}
function limit(text, maxLength) {
    if (text === undefined || text.trim() === '') {
        return undefined;
    }
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
async function finderSelection() {
    if (hs.application.frontmost()?.bundleID !== FINDER) {
        return undefined;
    }
    const result = await hs.osascript.applescript(FINDER_SELECTION);
    return typeof result.result === 'string' ? result.result : undefined;
}
async function ocrOfFrontWindow() {
    const window = hs.window.frontmostWindow();
    if (window === null) {
        return undefined;
    }
    const image = await hs.window.snapshotForID(window.id);
    const file = `${hs.fs.tempDirectory()}/pi-pilot-ocr-${Date.now()}.png`;
    try {
        if (!image.saveToFile(file)) {
            return undefined;
        }
        const result = await hs.ocr.recognizeText(file, null);
        return result.text;
    }
    finally {
        hs.fs.deletePath(file);
    }
}
async function captureContext(withOcr, maxLength) {
    const window = hs.window.frontmostWindow();
    const selection = hs.ax
        .focusedElement()
        ?.attributeValue('AXSelectedText');
    return {
        selection: limit(typeof selection === 'string' ? selection : undefined, maxLength),
        app: hs.application.frontmost()?.name ?? undefined,
        title: window?.title ?? undefined,
        finderSelection: await finderSelection(),
        ocr: withOcr ? limit(await ocrOfFrontWindow(), maxLength) : undefined,
    };
}
function formatContext(context) {
    const lines = [];
    if (context.app !== undefined) {
        lines.push(`Front app: ${context.app}`);
    }
    if (context.title !== undefined) {
        lines.push(`Window: ${context.title}`);
    }
    if (context.finderSelection !== undefined) {
        lines.push(`Finder selection: ${context.finderSelection}`);
    }
    if (context.selection !== undefined) {
        lines.push(`Selected text:\n${context.selection}`);
    }
    if (context.ocr !== undefined) {
        lines.push(`Text on screen (OCR):\n${context.ocr}`);
    }
    return lines.length === 0
        ? ''
        : `[Context from the screen]\n${lines.join('\n')}`;
}
async function regionText(maxLength) {
    if (!hs.permissions.checkScreenRecording()) {
        hs.permissions.requestScreenRecording();
        (0, log_js_1.alertUser)('Pi Pilot needs Screen Recording permission to read a region');
        return undefined;
    }
    const file = `${hs.fs.tempDirectory()}/pi-pilot-region-${Date.now()}.png`;
    try {
        await hs.task
            .runAsync(SCREENCAPTURE, ['-i', '-x', file])
            .catch(() => undefined);
        if (!hs.fs.exists(file)) {
            return undefined;
        }
        const result = await hs.ocr.recognizeText(file, null);
        return limit(result.text, maxLength);
    }
    finally {
        if (hs.fs.exists(file)) {
            hs.fs.deletePath(file);
        }
    }
}
