/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi UI handles and abort signals are mutable platform types */
import { promptTarget } from './format.ts';

export type Choice = 'once' | 'session' | 'deny';

export const OPTION_ONCE = 'Allow once';
export const OPTION_SESSION = 'Allow for this session';
export const OPTION_DENY = 'Deny';

export type PromptUi = {
  readonly select: (
    title: string,
    options: string[],
    opts?: { timeout?: number; signal?: AbortSignal },
  ) => Promise<string | undefined>;
};

export type PromptRequest = {
  readonly reason: string;
  readonly target: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal | undefined;
  /** Checked when the request reaches the front of the queue; a result skips the dialog. */
  readonly precheck?: () => Choice | undefined;
  /** Runs before the next queued dialog starts, so a later request can see the answer. */
  readonly onChoice?: (choice: Choice) => void;
};

function toChoice(answer: string | undefined): Choice {
  if (answer === OPTION_ONCE) {
    return 'once';
  }
  if (answer === OPTION_SESSION) {
    return 'session';
  }
  return 'deny';
}

async function showDialog(ui: PromptUi, request: PromptRequest): Promise<Choice> {
  const answer = await ui.select(
    `Guard: ${request.reason}\n${promptTarget(request.target)}`,
    [OPTION_ONCE, OPTION_SESSION, OPTION_DENY],
    {
      timeout: request.timeoutMs,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    },
  );
  return toChoice(answer);
}

async function runAfter(
  previous: Promise<unknown>,
  ui: PromptUi,
  request: PromptRequest,
): Promise<Choice> {
  try {
    await previous;
  } catch {
    // A failed dialog belongs to its own caller; it must not wedge the queue.
  }
  const choice = request.precheck?.() ?? (await showDialog(ui, request));
  request.onChoice?.(choice);
  return choice;
}

/**
 * Tools run in parallel, so every dialog goes through one promise chain and shows alone.
 * A timeout, an abort or any other answer is `deny`.
 */
export class Prompter {
  private tail: Promise<unknown> = Promise.resolve();

  public async confirm(ui: PromptUi, request: PromptRequest): Promise<Choice> {
    const result = runAfter(this.tail, ui, request);
    this.tail = result;
    const choice = await result;
    return choice;
  }
}

export function createPrompter(): Prompter {
  return new Prompter();
}
