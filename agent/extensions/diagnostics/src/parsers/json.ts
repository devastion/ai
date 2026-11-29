/** Parses JSON without throwing. Checkers may print text before the JSON, so it falls back to the first brace or bracket. */
export function parseJson(output: string): unknown {
  const text = output.trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.search(/[[{]/u);
    if (start <= 0) {
      return undefined;
    }
    try {
      return JSON.parse(text.slice(start));
    } catch {
      return undefined;
    }
  }
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function int(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export { isRecord } from '@devastion/pi-lib';
