import { defaultConfig } from './config.ts';
import type { GuardConfig, LoadResult } from './config.ts';

export type DecisionLabel =
  | 'deny'
  | 'ask-approved'
  | 'ask-approved-session'
  | 'ask-denied'
  | 'ask-denied-no-ui'
  | 'ask-paused';

export type LogEntry = {
  readonly timestamp: number;
  readonly tool: string;
  readonly target: string;
  readonly ruleId: string;
  readonly decision: DecisionLabel;
  readonly source: string;
};

export function sessionKey(tool: string, target: string): string {
  return `${tool}\u0000${target}`;
}

/** Everything `guard` remembers. Cleared on `session_start`. */
export class GuardState {
  public config: GuardConfig = defaultConfig();
  public loadedFiles: readonly string[] = [];
  public blocks = 0;
  public pausedUntil = 0;
  public readonly approvals = new Set<string>();
  /** Inspected target per tool call id, for the `tool_execution_start` re-check. */
  public readonly inspected = new Map<string, string>();
  public readonly log: LogEntry[] = [];

  public resetSession(): void {
    this.approvals.clear();
    this.inspected.clear();
    this.log.length = 0;
    this.blocks = 0;
    this.pausedUntil = 0;
  }

  public applyLoad(result: LoadResult): void {
    this.config = result.config;
    this.loadedFiles = result.loaded;
  }

  public pauseFor(ms: number): void {
    this.pausedUntil = Date.now() + ms;
  }

  public resume(): void {
    this.pausedUntil = 0;
  }

  public isPaused(): boolean {
    return this.pausedUntil > Date.now();
  }

  public statusText(): string {
    if (this.isPaused()) {
      return 'guard paused';
    }
    return this.blocks > 0 ? `guard ✗${String(this.blocks)}` : 'guard';
  }
}
