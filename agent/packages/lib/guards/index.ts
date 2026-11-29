/** Narrows parsed JSON or event payloads to a plain object. Arrays do not count. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Guard for an integer that is at least `min`. */
export function isCount(min: number): (value: unknown) => value is number {
  return (value): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min;
}

/** A finite number that is zero or more. */
export function isSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** A finite number greater than zero. */
export function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Turns a guard into a parser that gives the value when it passes and `undefined` otherwise. */
export function orUndefined<T>(
  guard: (value: unknown) => value is T,
): (value: unknown) => T | undefined {
  return (value) => (guard(value) ? value : undefined);
}

export type FieldSpec<T> = {
  readonly raw: Readonly<Record<string, unknown>>;
  readonly key: string;
  readonly guard: (value: unknown) => value is T;
  /** What the key must be, for the warning, e.g. `an integer >= 0`. */
  readonly expects: string;
  readonly fallback: T;
  readonly warn: (message: string) => void;
  /** Names the key in the warning, e.g. `notify: "ntfy.url"`. */
  readonly label: (key: string) => string;
};

/** Reads one config key: absent gives the fallback silently, a wrong type warns and falls back. */
export function readField<T>(spec: FieldSpec<T>): T {
  const value = spec.raw[spec.key];
  if (value === undefined) {
    return spec.fallback;
  }
  if (spec.guard(value)) {
    return value;
  }
  spec.warn(
    `${spec.label(spec.key)} must be ${spec.expects}; using ${JSON.stringify(spec.fallback)}`,
  );
  return spec.fallback;
}

/** Message of a thrown value, which is not always an `Error`. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
