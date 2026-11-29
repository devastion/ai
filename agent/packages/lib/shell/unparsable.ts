/** What the shell helpers return for a command they cannot follow. */
export const UNPARSABLE = '__UNPARSABLE__';

/** Thrown inside the tokenizer; `tokenize` turns it into {@link UNPARSABLE}. */
export class UnparsableError extends Error {
  public override readonly name = 'UnparsableError';

  public constructor() {
    super(UNPARSABLE);
  }
}
