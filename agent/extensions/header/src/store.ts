/** One item of the environment line. */
export type Part = { readonly icon: string; readonly label: string };

export type HeaderState = {
  readonly os: Part | undefined;
  readonly editor: Part | undefined;
  readonly piBolt: Part | undefined;
  /** `active`: the ssh extension reports a remote, so the local environment line would mislead. */
  readonly ssh: 'unknown' | 'active' | 'inactive';
};

export function initialState(): HeaderState {
  return { os: undefined, editor: undefined, piBolt: undefined, ssh: 'unknown' };
}

/** Cached state. `render` only reads it; detectors write it and ask for a re-render. */
export class Store {
  private current: HeaderState = initialState();
  private readonly listeners = new Set<() => void>();

  public get state(): HeaderState {
    return this.current;
  }

  public update(patch: Partial<HeaderState>): void {
    this.current = { ...this.current, ...patch };
    this.notify();
  }

  public reset(): void {
    this.current = initialState();
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
