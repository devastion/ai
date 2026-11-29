export type Option = {
  readonly label: string;
  readonly description?: string;
  readonly recommended?: boolean;
};

export type Question = {
  readonly header: string;
  readonly question: string;
  readonly options: readonly Option[];
  readonly multiSelect?: boolean;
  readonly allowOther?: boolean;
  readonly default?: readonly string[];
};

export type AskUserParams = {
  readonly questions: readonly Question[];
  readonly context?: string;
};

export type Status = 'answered' | 'cancelled' | 'timeout' | 'unavailable';
export type AnswerSource = 'user' | 'default' | 'none';

export type AnswerDetail = {
  readonly header: string;
  readonly selected: readonly string[];
  readonly other?: string;
  readonly source: AnswerSource;
};

/** Also the `structuredContent` of every result; keep it JSON-shaped. */
export type AskUserDetails = {
  status: Status;
  questions: Array<{ header: string; question: string }>;
  answers: Array<{ header: string; selected: string[]; other?: string; source: AnswerSource }>;
  durationMs: number;
};

/** What a dialog or fallback hands back to the tool. */
export type Collected =
  | { readonly status: 'answered'; readonly answers: readonly AnswerDetail[] }
  | { readonly status: 'cancelled' | 'timeout' };
