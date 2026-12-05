import { defaultConfig } from './config.ts';
import type { StatuslineConfig } from './config.ts';
import type { GitInfo } from './git.ts';
import type { RateLimit } from './ratelimit.ts';
import type { CacheRate, ContextInfo, TokenTotals } from './usage.ts';

export type RunState = {
  readonly startedAt: number;
  /** `undefined` while the run is in progress. */
  readonly endedAt: number | undefined;
};

export type StatusState = {
  readonly cwd: string;
  readonly home: string;
  readonly config: StatuslineConfig;
  /** `undefined` outside a repository, or before the first refresh. */
  readonly git: GitInfo | undefined;
  /** Resolved `SKILL.md` paths in read order. */
  readonly skills: readonly string[];
  readonly sessionName: string | undefined;
  readonly model: { readonly name: string; readonly provider: string } | undefined;
  readonly thinking: string;
  readonly context: ContextInfo | undefined;
  readonly cache: CacheRate | undefined;
  readonly cost: number;
  readonly tokens: TokenTotals;
  /** Per provider, the windows to show in display order. */
  readonly rateLimits: ReadonlyMap<string, readonly RateLimit[]>;
  readonly run: RunState | undefined;
};

export function initialState(): StatusState {
  return {
    cwd: '',
    home: '',
    config: defaultConfig(),
    git: undefined,
    skills: [],
    sessionName: undefined,
    model: undefined,
    thinking: 'off',
    context: undefined,
    cache: undefined,
    cost: 0,
    tokens: { input: 0, output: 0 },
    rateLimits: new Map(),
    run: undefined,
  };
}

/** Cached state. `render` only reads it; events write it and ask for a re-render. */
export class Store {
  private current: StatusState = initialState();
  private readonly listeners = new Set<() => void>();

  public get state(): StatusState {
    return this.current;
  }

  public update(patch: Partial<StatusState>): void {
    this.current = { ...this.current, ...patch };
    this.notify();
  }

  public reset(patch: Partial<StatusState>): void {
    this.current = { ...initialState(), ...patch };
    this.notify();
  }

  public notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
