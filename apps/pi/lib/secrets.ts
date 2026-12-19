import { isRecord } from '@devastion/shared/json';
import type { BashOperations, EventBus } from '@earendil-works/pi-coding-agent';
import { stripTerminalSequences } from '@earendil-works/pi-tui';

export const redactionMarker = /\[REDACTED:[A-Z_]+\]/u;
const field =
  /(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|(?:access|refresh|auth|session|id|bearer)?[_-]?token|password|passwd|(?:client[_-]?)?secret(?:[_-]?access[_-]?key)?|private[_-]?key|authorization)/iu;
const credential = new RegExp(`(?:^|[_-])${field.source}$`, 'iu');
const assignment = new RegExp(
  String.raw`((?:\b|_)${field.source}["']?[ \t]*(?::|=(?![=>]))[ \t]*)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s,;&"'{}]+)`,
  'giu',
);

const openCredential = new RegExp(
  String.raw`(?:\b|_)${field.source}["']?[ \t]*(?::|=(?![=>]))[ \t]*(?:"(?:[^"\\]|\\.)*|'[^']*)$`,
  'iu',
);

export function redact(text: string): string {
  return text
    .replaceAll(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu,
      '[REDACTED:PRIVATE_KEY]',
    )
    .replaceAll(
      /\b(?:sk-(?:ant-|proj-)?[\w-]{16,}|(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza)[\w-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}\b)/gu,
      '[REDACTED:API_KEY]',
    )
    .replaceAll(
      /(\b(?:Bearer|Basic)[ \t]+)[\w.+/~=-]{6,}/giu,
      '$1[REDACTED:AUTH]',
    )
    .replaceAll(/(\b[a-z][\w+.-]{0,32}:\/\/)[^\s/@]+@/giu, '$1[REDACTED:AUTH]@')
    .replaceAll(assignment, (match, prefix: string, value: string) => {
      const quote =
        value.startsWith('"') || value.startsWith("'") ? value[0] : '';
      if (
        !quote &&
        /^(?:string|number|boolean|undefined|null|false|true|Bearer|Basic)$/iu.test(
          value,
        )
      ) {
        return match;
      }
      return `${prefix}${quote}[REDACTED:SECRET]${quote}`;
    });
}

function redactSplitText(content: Array<unknown>, mask: typeof redact) {
  const blocks = content
    .filter(isRecord)
    .filter((part) => part.type === 'text' && typeof part.text === 'string');
  if (blocks.length < 2) {
    return;
  }
  const joined = blocks.map((part) => part.text).join('');
  const masked = mask(joined);
  if (
    joined !== masked &&
    blocks.map((part) => mask(String(part.text))).join('') !== masked
  ) {
    blocks.forEach((part, index) => {
      part.text = index === 0 ? masked : '';
    });
  }
}

export function redactData<T>(data: T, mask = redact): T {
  const copy = structuredClone(data);
  const seen = new WeakSet<object>();
  function visit(value: unknown, depth: number) {
    if (depth > 64) {
      throw new Error('Unsupported redaction depth');
    }
    if (!Array.isArray(value) && !isRecord(value)) {
      return;
    }
    if (seen.has(value)) {
      return;
    }
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
      if (key === 'content' && Array.isArray(item)) {
        redactSplitText(item, mask);
      }
      // Field names are schema, not data. Checking them against the exact-value
      // mask would reject every payload once a short registered value occurs in
      // a name such as `text`.
      if (redact(key) !== key) {
        throw new Error('Unsafe field name');
      }
      if (credential.test(key) && typeof item === 'number') {
        Object.defineProperty(value, key, { value: 0 });
        continue;
      }
      if (typeof item !== 'string') {
        visit(item, depth + 1);
        continue;
      }
      if (
        isRecord(value) &&
        ((value.type === 'thinking' &&
          (key === 'signature' || key === 'thinkingSignature')) ||
          (value.type === 'text' && key === 'textSignature') ||
          (value.type === 'reasoning' && key === 'encrypted_content') ||
          (key === 'data' && value.type === 'image'))
      ) {
        continue;
      }
      const masked =
        credential.test(key) && item ? '[REDACTED:SECRET]' : mask(item);
      if (masked !== item) {
        Object.defineProperty(value, key, { value: masked });
      }
    }
  }
  const root = { copy };
  visit(root, 0);
  return root.copy;
}

export function installMask(events: EventBus) {
  const values = new Set<string>();
  let ordered: Array<string> = [];
  const mask = (text: string) => {
    for (const value of ordered) {
      text = text.replaceAll(value, '[REDACTED:EXACT]');
    }
    return redact(text);
  };
  const off = events.on('secretify:register', (data) => {
    if (!isRecord(data) || !Array.isArray(data.values)) {
      return;
    }
    for (const value of data.values) {
      if (typeof value !== 'string' || !value) {
        continue;
      }
      values.add(value);
      const normalized = stripTerminalSequences(value).replaceAll('\r', '');
      if (normalized) {
        values.add(normalized);
      }
      values.add(JSON.stringify(value).slice(1, -1));
      values.add(encodeURIComponent(value.toWellFormed()));
      values.add(Buffer.from(value).toString('base64'));
      values.add(Buffer.from(value).toString('base64url'));
    }
    ordered = [...values].sort((a, b) => b.length - a.length);
  });
  const query = events.on('secretify:mask', (callback) => {
    if (typeof callback === 'function') {
      Reflect.apply(callback, undefined, [
        mask,
        ordered.some((value) => value.includes('\n')),
      ]);
    }
  });
  return {
    mask,
    close: () => {
      off();
      query();
      values.clear();
      ordered = [];
    },
  };
}

export function sessionMask(events: EventBus) {
  const result = { mask: redact, multiline: false };
  events.emit('secretify:mask', (mask: typeof redact, multiline: boolean) => {
    result.mask = mask;
    result.multiline = multiline;
  });
  return result;
}

export function maskedBash(
  backend: BashOperations,
  events: EventBus,
): BashOperations {
  return {
    async exec(command, cwd, options) {
      const decoder = new TextDecoder();
      let pending = '';
      let withheld = false;
      function flush(final: boolean) {
        if (withheld) {
          return;
        }
        const { mask, multiline } = sessionMask(events);
        const end = final
          ? pending.length
          : multiline
            ? 0
            : pending.lastIndexOf('\n') + 1;
        if (end) {
          const text = stripTerminalSequences(pending.slice(0, end)).replaceAll(
            '\r',
            '',
          );
          const unfinished = openCredential.test(text);
          const privateKey = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/u.test(
            text.slice(text.lastIndexOf('-----END ') + 1),
          );
          if (final || (!unfinished && !privateKey)) {
            pending = pending.slice(end);
            options.onData(
              Buffer.from(unfinished ? '[REDACTED:INCOMPLETE]' : mask(text)),
            );
          }
        }
        if (pending.length > 1024 * 1024) {
          withheld = true;
          pending = '';
          options.onData(Buffer.from('[REDACTED:OVERSIZE]\n'));
        }
      }
      const result = await backend.exec(command, cwd, {
        ...options,
        onData(bytes) {
          if (withheld) {
            return;
          }
          pending += decoder.decode(bytes, { stream: true });
          flush(false);
        },
      });
      pending += decoder.decode();
      flush(true);
      return result;
    },
  };
}
