export interface TraceContext {
  traceId: string;
  parentSpanId?: string;
}

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

function allZero(hex: string): boolean {
  return /^0+$/.test(hex);
}

export function parseTraceparent(
  value: string | undefined,
): TraceContext | undefined {
  const match = value === undefined ? null : TRACEPARENT.exec(value);
  const traceId = match?.[1];
  const parentSpanId = match?.[2];
  if (
    traceId === undefined ||
    parentSpanId === undefined ||
    allZero(traceId) ||
    allZero(parentSpanId)
  ) {
    return undefined;
  }
  return { traceId, parentSpanId };
}

export function formatTraceparent(traceId: string, spanId: string): string {
  return `00-${traceId}-${spanId}-01`;
}
