export const RULE_BODY_LIMIT = 4096;
export const BLOCK_LIMIT = 8192;

export type RuleMatch = {
  readonly file: string;
  readonly body: string;
  /** The glob of the rule that matched the path. */
  readonly glob: string;
};

export type Formatted = {
  readonly text: string;
  /** Files whose rule is part of `text`. */
  readonly files: readonly string[];
};

const REPLACEMENT = '\uFFFD';
const TRUNCATED = '\n[truncated]';

function bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** Cuts `text` to at most `limit` bytes without leaving half a character. */
export function truncateBytes(text: string, limit: number): string {
  if (bytes(text) <= limit) {
    return text;
  }
  const cut = Buffer.from(text, 'utf8').subarray(0, Math.max(0, limit)).toString('utf8');
  return cut.endsWith(REPLACEMENT) ? cut.slice(0, -1) : cut;
}

/** Cuts `text` to at most `limit` bytes, the last ones being a `[truncated]` marker. */
export function truncateWithMarker(text: string, limit: number): string {
  return bytes(text) <= limit
    ? text
    : `${truncateBytes(text, limit - bytes(TRUNCATED))}${TRUNCATED}`;
}

function open(match: RuleMatch): string {
  return `<rules file="${match.file}" applies-to="${match.glob}">\n`;
}

const CLOSE = '\n</rules>';

function fit(match: RuleMatch, room: number): string | undefined {
  if (room < 0) {
    return undefined;
  }
  const body = truncateWithMarker(match.body, room);
  return bytes(body) <= room ? body : undefined;
}

/**
 * One `<rules>` block per match, in the given order, at most `limit` bytes in total (scoped-rules
 * spec §4). A rule that no longer fits is cut; one with no room at all is left out, so it is
 * shown on the next match.
 */
export function formatRules(matches: readonly RuleMatch[], limit = BLOCK_LIMIT): Formatted {
  const parts: string[] = [];
  const files: string[] = [];
  let used = 0;
  for (const match of matches) {
    const separator = parts.length === 0 ? 0 : 1;
    const frame = bytes(open(match)) + bytes(CLOSE) + separator;
    const body = fit(match, limit - used - frame);
    if (body !== undefined) {
      parts.push(`${open(match)}${body}${CLOSE}`);
      files.push(match.file);
      used += frame + bytes(body);
    }
  }
  return { text: parts.join('\n'), files };
}
