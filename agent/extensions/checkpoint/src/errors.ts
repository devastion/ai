export type GitErrorKind = 'missing' | 'timeout' | 'failed';

export class GitError extends Error {
  public readonly kind: GitErrorKind;

  public constructor(kind: GitErrorKind, message: string) {
    super(message);
    this.name = 'GitError';
    this.kind = kind;
  }
}

export function isGitMissing(error: unknown): boolean {
  return error instanceof GitError && error.kind === 'missing';
}
