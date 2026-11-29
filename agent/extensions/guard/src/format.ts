const REASON_TARGET_LIMIT = 200;
const PROMPT_TARGET_LIMIT = 500;

export const NO_UI_SUFFIX = '(no UI to confirm)';

export function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

export function promptTarget(target: string): string {
  return truncate(target, PROMPT_TARGET_LIMIT);
}

export type BlockInfo = {
  readonly ruleId: string;
  readonly reason: string;
  readonly target: string;
  /** Appended after the standard text, for example {@link NO_UI_SUFFIX}. */
  readonly suffix?: string;
};

/** The text returned to the model for a blocked call. */
export function blockReason(info: BlockInfo): string {
  const text =
    `Blocked by guard [${info.ruleId}]: ${info.reason.replace(/\.$/u, '')}. ` +
    `Target: ${truncate(info.target, REASON_TARGET_LIMIT)}. ` +
    'Do not retry this with an equivalent command or a different tool. ' +
    'Tell the user what you need and why, and let them run it or approve it.';
  return info.suffix === undefined ? text : `${text} ${info.suffix}`;
}

const SECRET_ASSIGNMENT =
  /\b(?<name>[A-Za-z_]*(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD)[A-Za-z_]*)=\S+/gu;

/** Hide the value of `NAME=value` secret assignments before a command is logged. */
export function redact(text: string): string {
  return text.replaceAll(SECRET_ASSIGNMENT, '$<name>=***');
}
