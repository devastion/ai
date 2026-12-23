/** The message to print for a thrown value, which need not be an Error. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
