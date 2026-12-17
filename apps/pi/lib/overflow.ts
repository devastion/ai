import { randomUUID } from 'node:crypto';

import { asRecord } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { isSshRouted } from './events.ts';
import { sessionMask } from './secrets.ts';

export const overflowEvent = 'context:research-output';
const research = new Set(['web_search', 'web_fetch', 'docs_fetch', 'github']);
const capacity = 4 * 1024 * 1024;
const page = 6000;
type Source = { tool: string; text: string; bytes: number };

function result(text: string) {
  return { content: [{ type: 'text' as const, text }], details: undefined };
}

export function installOverflow(pi: ExtensionAPI) {
  const sources = new Map<string, Source>();
  const pending = new Map<string, string>();
  const issued = new Set<string>();
  pi.on('turn_start', () => issued.clear());
  let captured = 0;
  let returned = 0;
  function clear() {
    sources.clear();
    pending.clear();
    issued.clear();
    captured = returned = 0;
  }
  pi.on('session_start', clear);
  pi.on('session_tree', clear);
  pi.on('session_shutdown', clear);
  const unsubscribe = pi.events.on(overflowEvent, (data) => {
    const item = asRecord(data);
    if (
      typeof item?.id === 'string' &&
      pending.has(item.id) &&
      typeof item.text === 'string' &&
      item.text.length <= 1024 * 1024
    ) {
      pending.set(item.id, sessionMask(pi.events).mask(item.text));
    }
  });
  pi.on('session_shutdown', unsubscribe);
  pi.on('tool_call', (event) => {
    if (
      !research.has(event.toolName) ||
      event.parentToolCallId ||
      isSshRouted(pi.events) ||
      pending.size >= 8
    ) {
      return;
    }
    const active = pi.getActiveTools();
    if (active.includes('context_search') && active.includes('context_get')) {
      pending.set(event.toolCallId, '');
    }
  });
  pi.on('tool_execution_end', ({ toolCallId }) => {
    pending.delete(toolCallId);
  });
  pi.on('tool_result', (event) => {
    const text = pending.get(event.toolCallId);
    pending.delete(event.toolCallId);
    if (
      !text ||
      event.isError ||
      event.parentToolCallId ||
      !research.has(event.toolName) ||
      isSshRouted(pi.events)
    ) {
      return;
    }
    const bytes = Buffer.byteLength(text);
    if (bytes > capacity) {
      return;
    }
    let total = [...sources.values()].reduce(
      (sum, item) => sum + item.bytes,
      bytes,
    );
    for (const [key, item] of sources) {
      if (total <= capacity && sources.size < 32) {
        break;
      }
      if (issued.has(key)) {
        return;
      }
      total -= item.bytes;
      sources.delete(key);
    }
    const id = randomUUID();
    issued.add(id);
    sources.set(id, { tool: event.toolName, text, bytes });
    const receipt = `[${event.toolName}: ${text.length} characters; session source ${id}. Use context_search or context_get with this id.]\n${text.slice(0, 1200)}`;
    captured += event.content.reduce(
      (n, item) => n + (item.type === 'text' ? item.text.length : 0),
      0,
    );
    returned += receipt.length;
    return { content: [{ type: 'text', text: receipt }] };
  });

  function search(query: string, id?: string) {
    const needle = query.trim().toLowerCase();
    if (!needle || needle.length > 200) {
      return 'Provide 1–200 characters.';
    }
    const lines: Array<string> = [];
    for (const [key, source] of [...sources].reverse()) {
      if (id && id !== key) {
        continue;
      }
      const safe = sessionMask(pi.events).mask(source.text);
      const lower = safe.toLowerCase();
      let at = lower.indexOf(needle);
      while (at !== -1) {
        const offset = Math.max(0, at - 100);
        lines.push(
          `${key} · ${source.tool} · offset ${offset}\n${safe.slice(offset, at + needle.length + 100)}`,
        );
        if (lines.length === 10) {
          return lines.join('\n\n');
        }
        at = lower.indexOf(needle, at + needle.length);
      }
    }
    return lines.join('\n\n') || 'No matching session output.';
  }
  const id = Type.String({ minLength: 1, maxLength: 64 });
  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  };
  pi.registerTool({
    name: 'context_search',
    label: 'Search captured output',
    annotations,
    description:
      'Find literal text in this session’s large research results. Returns snippets with source IDs and offsets.',
    parameters: Type.Object(
      {
        query: Type.String({ minLength: 1, maxLength: 200 }),
        id: Type.Optional(id),
      },
      { additionalProperties: false },
    ),
    async execute(_call, input) {
      const text = search(input.query, input.id);
      returned += text.length;
      return result(text);
    },
  });
  pi.registerTool({
    name: 'context_get',
    label: 'Read captured output',
    annotations,
    description:
      'Read up to 6000 characters of a session source, starting at a zero-based UTF-16 offset.',
    parameters: Type.Object(
      {
        id,
        offset: Type.Optional(Type.Integer({ minimum: 0, maximum: capacity })),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: page })),
      },
      { additionalProperties: false },
    ),
    async execute(_call, { id, offset = 0, limit = page }) {
      const source = sources.get(id);
      if (!source) {
        return result('Source unavailable or expired.');
      }
      const safe = sessionMask(pi.events).mask(source.text);
      if (offset >= safe.length) {
        return result('Offset beyond source.');
      }
      const end = offset + limit;
      const text =
        safe.slice(offset, end) +
        (end < safe.length ? `\n[Next offset: ${end}]` : '');
      returned += text.length;
      return result(text);
    },
  });
  function summary() {
    return `Overflow: ${sources.size} sources · ${captured} original vs ${returned} returned characters (including retrieval)`;
  }
  function command(args: string) {
    if (args === 'clear') {
      clear();
      return 'Session overflow cleared.';
    }
    if (args === 'list') {
      return [
        summary(),
        ...[...sources].map(
          ([key, item]) => `${key} · ${item.tool} · ${item.bytes} bytes`,
        ),
      ].join('\n');
    }
    if (args.startsWith('search ')) {
      return search(args.slice(7));
    }
    return 'Usage: /context [list | search <text> | clear]';
  }
  return { summary, command };
}
