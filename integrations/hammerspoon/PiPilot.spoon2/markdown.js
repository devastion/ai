// Generated from init.ts by scripts/build.ts: do not edit.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderMarkdown = renderMarkdown;
exports.escapeText = escapeText;
const FENCE = '```';
function escapeHtml(value) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}
function inline(value) {
    return value
        .replaceAll(/`([^`]+)`/g, '<code>$1</code>')
        .replaceAll(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}
function renderMarkdown(source) {
    const out = [];
    let code = false;
    let list = false;
    const closeList = () => {
        if (list) {
            out.push('</ul>');
            list = false;
        }
    };
    for (const raw of escapeHtml(source).split('\n')) {
        if (raw.startsWith(FENCE)) {
            closeList();
            out.push(code ? '</code></pre>' : '<pre><code>');
            code = !code;
            continue;
        }
        if (code) {
            out.push(raw);
            continue;
        }
        const item = /^\s*[-*] (.*)$/.exec(raw);
        if (item?.[1] !== undefined) {
            if (!list) {
                out.push('<ul>');
                list = true;
            }
            out.push(`<li>${inline(item[1])}</li>`);
            continue;
        }
        closeList();
        const heading = /^#{1,3} (.*)$/.exec(raw);
        if (heading?.[1] !== undefined) {
            out.push(`<div class="heading">${inline(heading[1])}</div>`);
        }
        else {
            out.push(raw.trim() === '' ? '<br>' : `<p>${inline(raw)}</p>`);
        }
    }
    closeList();
    if (code) {
        out.push('</code></pre>');
    }
    return out.join('\n');
}
function escapeText(value) {
    return escapeHtml(value);
}
