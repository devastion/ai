const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const PAD_WIDTH = 2;

function pad2(value: number): string {
  return String(value).padStart(PAD_WIDTH, '0');
}

/** Stopwatch duration from seconds: `9s`, `3m 05s`, `1h 20m`. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  if (seconds < SECONDS_PER_MINUTE) {
    return `${String(seconds)}s`;
  }
  if (seconds < SECONDS_PER_HOUR) {
    const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    return `${String(minutes)}m ${pad2(seconds % SECONDS_PER_MINUTE)}s`;
  }
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  return `${String(hours)}h ${pad2(Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE))}m`;
}

const ELLIPSIS = '…';

/** Cuts to at most `max` characters (code points), ending in `…` when it cut. */
export function truncate(text: string, max: number): string {
  // UTF-16 length is never below the code point count, so a short string needs no cut.
  if (text.length <= max) {
    return text;
  }
  const chars: string[] = [];
  for (const char of text) {
    chars.push(char);
  }
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}${ELLIPSIS}`;
}
